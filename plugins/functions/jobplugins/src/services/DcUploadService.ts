import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { datasetIdTag, PrefectAPI } from "../api/PrefectAPI.ts";
import { PrefectDeploymentName, PrefectFlowName, PrefectTagNames } from "../const.ts";
import { scanUpload, type ScanResult } from "../../../_shared/uploadScan.ts";
import {
  checkDcFiles,
  type DcTables,
  DcUploadError,
  findAchillesTables,
  type UploadedFile,
} from "./DcUploadFiles.ts";
import {
  DC_DIRECT_DIALECTS_USE_TREX_VARIABLE,
  isTruthyVariable,
  resolveDcTarget,
  webapiCacheSourceKey,
} from "./dcTarget.ts";

const RUNNING_STATES = ["SCHEDULED", "PENDING", "RUNNING", "PAUSED"];
// A run whose worker was killed stays RUNNING. The flow uses the same limit (upload.py).
const DEAD_AFTER_MS = 2 * 60 * 60 * 1000;
const AUTH_TOKEN_LIFETIME_MS = 5 * 60 * 1000;

// deno-lint-ignore no-explicit-any
const statusOf = (error: any) => error?.response?.status ?? error?.status;

interface StoredUpload {
  nodeId: string;
  files: string[];
  tables: DcTables;
}

export class DcUploadService {
  constructor(private scan: (bytes: Uint8Array) => Promise<ScanResult> = (bytes) => scanUpload(bytes)) {}

  /** Checks and scans the files, then starts the flow that loads them. Returns the run id. */
  async upload(datasetId: string, files: UploadedFile[] | undefined, uploadedBy: string, token: string) {
    checkDcFiles(files);
    const portal = new PortalServerAPI(token);
    const prefect = new PrefectAPI(token);
    const dataset = await this.getDataset(datasetId, portal);

    for (const file of files!) await this.assertClean(file, datasetId);
    // The upload's own names could be the same, or need escaping in a URL.
    const stored = files!.map((file, i) => ({
      ...file,
      originalname: `${i + 1}.${file.originalname.split(".").pop()!.toLowerCase()}`,
    }));
    const tables = findAchillesTables(stored);

    await this.assertNoRunningLoad(datasetId, prefect);
    const target = await this.resolveTarget(dataset, portal, prefect);

    const upload: StoredUpload = {
      nodeId: `dc-upload-${crypto.randomUUID()}`,
      files: stored.map((file) => file.originalname),
      tables,
    };
    try {
      for (const file of stored) {
        await portal.uploadFile(upload.nodeId, new File([file.buffer as BlobPart], file.originalname, { type: file.mimetype }));
      }
      return await this.startFlow(datasetId, {
        ...target,
        upload,
        uploadedBy,
        fileNames: files!.map((file) => file.originalname),
      }, prefect);
    } catch (error) {
      // The flow deletes the files itself, but it did not start.
      await Promise.allSettled(upload.files.map((file) => portal.deleteFile(upload.nodeId, file)));
      throw error;
    }
  }

  /** The shared vocabulary of a No CDM dataset has moved: rebuild what was built from it. */
  async rebuildVocabulary(datasetId: string, token: string) {
    const portal = new PortalServerAPI(token);
    const prefect = new PrefectAPI(token);
    const dataset = await this.getDataset(datasetId, portal);
    if (dataset.schemaOption !== "no_cdm") throw new DcUploadError("unsupported");
    const target = await this.resolveTarget(dataset, portal, prefect);
    return await this.startFlow(datasetId, { ...target, upload: null }, prefect);
  }

  private async getDataset(datasetId: string, portal: PortalServerAPI) {
    // deno-lint-ignore no-explicit-any
    let dataset: any;
    try {
      dataset = await portal.getDataset(datasetId);
    } catch (error) {
      if (statusOf(error) !== 404) throw error;
    }
    if (!dataset) throw new DcUploadError("dataset-not-found");
    // Other types have no dashboard in Atlas.
    if (dataset.schemaOption !== "no_cdm" && dataset.type !== "webapi") throw new DcUploadError("unsupported");
    return dataset;
  }

  private async assertClean(file: UploadedFile, datasetId: string) {
    const scan = await this.scan(file.buffer);
    if (scan.status !== "infected" && scan.status !== "unavailable") return;
    console.error(`DC upload ${file.originalname} for dataset ${datasetId} refused: ${JSON.stringify(scan)}`);
    throw new DcUploadError(scan.status === "infected" ? "blocked" : "scan-unavailable");
  }

  // Two loads of one dataset would write the same staging tables.
  private async assertNoRunningLoad(datasetId: string, prefect: PrefectAPI) {
    const runs = await prefect.getFlowRunsByDataset(
      datasetId,
      PrefectTagNames.DATA_CHARACTERIZATION,
      `DC_upload_${datasetId}`,
    );
    const isDead = (run: { start_time?: string }) =>
      !!run.start_time && Date.now() - Date.parse(run.start_time) > DEAD_AFTER_MS;
    if (runs.some((run) => RUNNING_STATES.includes(run.state_type) && !isDead(run))) throw new DcUploadError("busy");
  }

  // deno-lint-ignore no-explicit-any
  private async resolveTarget(dataset: any, portal: PortalServerAPI, prefect: PrefectAPI) {
    if (dataset.schemaOption === "no_cdm") {
      try {
        const prepared = await portal.prepareNoCdmResults(dataset.id);
        return { ...prepared, databaseCode: "", isNoCdm: true, useSourceConnection: false, webapiSourceKey: dataset.id };
      } catch (error) {
        if (statusOf(error) === 409) throw new DcUploadError("no-vocabulary");
        throw error;
      }
    }
    const directDialectsUseTrex = isTruthyVariable(
      await prefect.getVariableValue(DC_DIRECT_DIALECTS_USE_TREX_VARIABLE),
    );
    // Where a normal run writes, because that is the schema Atlas reads.
    const { useSourceConnection, resultsSchema } = resolveDcTarget(dataset, undefined, undefined, directDialectsUseTrex);
    if (!resultsSchema) throw new DcUploadError("unsupported");
    const cacheId = dataset.cacheId ?? dataset.databaseCode;
    return {
      databaseCode: dataset.databaseCode,
      cacheId,
      resultsSchema,
      // A cache build copies the vocabulary into the CDM schema.
      vocabSchemaName: useSourceConnection ? dataset.vocabSchemaName : `${cacheId}.${dataset.schemaName}`,
      useSourceConnection,
      webapiSourceKey: webapiCacheSourceKey(dataset),
    };
  }

  private async startFlow(datasetId: string, options: object, prefect: PrefectAPI): Promise<string> {
    const flowRunId = await prefect.createFlowRun(
      `DC_upload_${datasetId}`,
      PrefectDeploymentName.DATA_CHARACTERIZATION,
      PrefectFlowName.DATA_CHARACTERIZATION,
      { options: { datasetId, ...options } },
      null,
      [datasetIdTag(datasetId)],
    );
    await prefect.createInputAuthToken(flowRunId);
    // The flow deletes the token once it has read it; this covers a flow that never starts.
    setTimeout(() => {
      prefect.deleteInputAuthToken(flowRunId).catch((error) =>
        console.error(`Could not delete the auth token of flow run ${flowRunId}: ${error}`)
      );
    }, AUTH_TOKEN_LIFETIME_MS);
    return flowRunId;
  }
}
