import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { datasetIdTag, PrefectAPI } from "../api/PrefectAPI.ts";
import { PrefectDeploymentName, PrefectFlowName, PrefectTagNames } from "../const.ts";
import { scanUpload, type ScanResult } from "../../../_shared/upload/scan.ts";
import {
  checkDcFiles,
  type DcTables,
  DcUploadError,
  findAchillesTables,
} from "./DcUploadFiles.ts";
import { noCdmError, scanError, statusOf, type UploadedFile } from "./uploadChecks.ts";

const RUNNING_STATES = ["SCHEDULED", "PENDING", "RUNNING", "PAUSED"];
// A run whose worker was killed stays RUNNING. The flow uses the same limit (upload.py).
const DEAD_AFTER_MS = 2 * 60 * 60 * 1000;
const AUTH_TOKEN_LIFETIME_MS = 5 * 60 * 1000;
// The flow (upload.py) sets it right before it replaces the old results.
const SAVING_LABEL = "d2e.saving";
// The browser makes the upload ID, so it can cancel before it knows the run.
const uploadKey = (datasetId: string, uploadId?: string) => uploadId && `dc_upload:${datasetId}:${uploadId}`;

interface StoredUpload {
  nodeId: string;
  files: string[];
  tables: DcTables;
}

export class DcUploadService {
  constructor(private scan: (bytes: Uint8Array) => Promise<ScanResult> = (bytes) => scanUpload(bytes)) {}

  /** For No CDM datasets only. Checks and scans the files, then starts the flow that loads them. Returns the run id. */
  async upload(
    datasetId: string,
    files: UploadedFile[] | undefined,
    uploadedBy: string,
    token: string,
    uploadId?: string,
  ) {
    checkDcFiles(files);
    const portal = new PortalServerAPI(token);
    const prefect = new PrefectAPI(token);
    await this.assertNoCdm(datasetId, portal);

    for (const file of files!) await this.assertClean(file, datasetId, uploadedBy);
    // The upload's own names could be the same, or need escaping in a URL.
    const stored = files!.map((file, i) => ({
      ...file,
      originalname: `${i + 1}.${file.originalname.split(".").pop()!.toLowerCase()}`,
    }));
    const tables = findAchillesTables(stored);

    await this.assertNoRunningLoad(datasetId, prefect);
    const target = await this.prepareTarget(datasetId, portal);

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
      }, prefect, uploadId);
    } catch (error) {
      // The flow deletes the files itself, but it did not start.
      await Promise.allSettled(upload.files.map((file) => portal.deleteFile(upload.nodeId, file)));
      throw error;
    }
  }

  /**
   * Cancels an upload at any stage. Before its run exists, a cancelled run takes its
   * place, so no flow starts. Later, the flow (upload.py) sees its state and keeps the old results.
   */
  async cancel(datasetId: string, uploadId: string, token: string) {
    const prefect = new PrefectAPI(token);
    const run = await prefect.createRunInState({
      flowName: PrefectFlowName.DATA_CHARACTERIZATION,
      name: `DC_upload_${datasetId}`,
      idempotencyKey: uploadKey(datasetId, uploadId),
      parameters: { options: { datasetId } },
    }, "CANCELLED");
    if (run.state_type === "CANCELLED") return;
    if (run.state_type !== "COMPLETED") await prefect.cancelFlowRun(run.id);
    if ((await prefect.getFlowRunState(run.id)).labels?.[SAVING_LABEL]) throw new Error("The results are already saved");
    if (run.state_type === "RUNNING") return;
    // The flow deletes the files itself, but now it will not start.
    const { nodeId, files }: StoredUpload = run.parameters.options.upload;
    const portal = new PortalServerAPI(token);
    await Promise.allSettled(files.map((file) => portal.deleteFile(nodeId, file)));
  }

  /** The shared vocabulary of a No CDM dataset has moved: rebuild what was built from it. */
  async rebuildVocabulary(datasetId: string, token: string) {
    const portal = new PortalServerAPI(token);
    const prefect = new PrefectAPI(token);
    await this.assertNoCdm(datasetId, portal);
    const target = await this.prepareTarget(datasetId, portal);
    return await this.startFlow(datasetId, { ...target, upload: null }, prefect);
  }

  private async assertNoCdm(datasetId: string, portal: PortalServerAPI) {
    const refused = await noCdmError(datasetId, portal);
    if (refused) throw new DcUploadError(refused === "has-cdm" ? "unsupported" : refused);
  }

  private async assertClean(file: UploadedFile, datasetId: string, user: string) {
    const scan = await this.scan(file.buffer);
    const error = scanError(scan, "DC", file.originalname, datasetId, user);
    if (error) throw new DcUploadError(error);
  }

  // Two loads of one dataset would replace each other's results.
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

  private async prepareTarget(datasetId: string, portal: PortalServerAPI) {
    try {
      return { ...await portal.prepareUploadedDcResults(datasetId), webapiSourceKey: datasetId };
    } catch (error) {
      if (statusOf(error) === 409) throw new DcUploadError("no-vocabulary");
      throw error;
    }
  }

  private async startFlow(datasetId: string, options: object, prefect: PrefectAPI, uploadId?: string): Promise<string> {
    const flowRunId = await prefect.createFlowRun(
      `DC_upload_${datasetId}`,
      PrefectDeploymentName.DATA_CHARACTERIZATION,
      PrefectFlowName.DATA_CHARACTERIZATION,
      { options: { datasetId, ...options } },
      null,
      [datasetIdTag(datasetId)],
      uploadKey(datasetId, uploadId),
    );
    // Cancelled before this: the call above returned that cancelled run and started nothing.
    if (uploadId && (await prefect.getFlowRunState(flowRunId)).state_type === "CANCELLED") {
      throw new Error("The upload was cancelled");
    }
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
