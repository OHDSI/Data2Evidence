import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { PrefectAPI } from "../api/PrefectAPI.ts";
import { StrategusAnalysisApi } from "../api/StrategusAnalysis.ts";
import { PrefectDeploymentName, PrefectFlowName } from "../const.ts";
import {
  PrefectAnalysisParamsTransformer,
  PrefectParamsTransformer,
} from "../utils/DataflowParser.ts";
import { AnalysisService } from "./AnalysisService.ts";
import { TransformationService } from "./DataTransformationService.ts";
import { env } from "../env.ts";

/** The run does not exist, or it is not a Strategus kernel run. */
export class StrategusFlowRunNotFoundError extends Error {
  constructor() {
    super("Strategus flow run not found");
    this.name = "StrategusFlowRunNotFoundError";
  }
}

/** The run cannot be cancelled: it already finished, or Prefect refused. */
export class StrategusFlowRunConflictError extends Error {
  constructor(
    public readonly state: string,
    message = `Flow run already finished with state ${state}`,
  ) {
    super(message);
    this.name = "StrategusFlowRunConflictError";
  }
}

const FINISHED_FLOW_RUN_STATES = ["COMPLETED", "FAILED", "CRASHED", "CANCELLED"];

export class PrefectService {
  private dataflowService;
  private prefectParamsTransformer;
  private prefectAnalysisParamsTransformer;
  private prefectApi;
  private strategusAnalysisApi;
  private analysisflowService;

  constructor() {
    this.dataflowService = new TransformationService();
    this.analysisflowService = new AnalysisService();
    this.prefectParamsTransformer = new PrefectParamsTransformer();
    this.prefectAnalysisParamsTransformer =
      new PrefectAnalysisParamsTransformer();
  }

  public async createFlowrun(id: string, token) {
    const revision = await this.dataflowService.getLatestGraphByCanvasId(id);
    const prefectParams = this.prefectParamsTransformer.transform(
      revision.flow,
    );

    const prefectApi = new PrefectAPI(token);
    const flowrunId = await prefectApi.createFlowRun(
      `Run ${revision.canvas.name}`,
      PrefectDeploymentName.UI_DATA_FLOW,
      PrefectFlowName.UI_DATA_FLOW,
      prefectParams,
    );
    await this.dataflowService.createDataflowRun(id, flowrunId);
    return flowrunId;
  }

  public async createAnalysisFlowRun(
    id: string,
    datasetId: string,
    tokenStudyCode: string,
    uploadResults: boolean | undefined,
    token: string,
  ) {
    const revision =
      await this.analysisflowService.getLastAnalysisflowRevision(id);
    const studyName = revision.canvas.name;
    const prefectParams = this.prefectAnalysisParamsTransformer.transform(
      revision.flow,
    );
    const portalServerApi = new PortalServerAPI(token);
    const dataset = await portalServerApi.getDataset(datasetId);
    const { schemaName, databaseCode } = dataset;
    const cacheId = dataset.cacheId ?? databaseCode;

    this.strategusAnalysisApi = new StrategusAnalysisApi(token);
    await this.strategusAnalysisApi.saveAnalysis(
      tokenStudyCode,
      revision.canvas.name,
      JSON.stringify(prefectParams),
      env.TREX__STRATEGUS_RESULTS_DB_NAME,
      "analysis-ui",
    );

    const prefectDeploymentName = PrefectDeploymentName.ANALYSIS_DATA_FLOW;
    const prefectFlowName = PrefectFlowName.ANALYSIS_DATA_FLOW;
    const prefectApi = new PrefectAPI(token);

    const flowRunId = await prefectApi.createFlowRun(
      revision.canvas.name,
      prefectDeploymentName,
      prefectFlowName,
      {
        ...prefectParams,
        options: {
          ...prefectParams.options,
          datasetId,
          schemaName,
          databaseCode,
          cacheId,
          studyName,
          tokenStudyCode,
          ...(uploadResults !== undefined ? { uploadResults } : {}),
        },
      },
    );
    console.log(
      `creating auth token for flowrun (PrefectService): ${flowRunId}`,
    );
    await prefectApi.createInputAuthToken(flowRunId);
    Promise.any([
      new Promise(() => {
        setTimeout(
          async () => {
            const msg = "Prefect input authtoken deletion";
            try {
              (await prefectApi.deleteInputAuthToken(flowRunId))
                ? console.log(`${msg} successful`)
                : console.log(`${msg} failed`);
            } catch (error) {
              console.log(`${msg} failed`);
              console.error(error);
            }
          },
          1000 * 60 * 5,
        );
      }),
    ]);
    await this.analysisflowService.createAnalysisflowRun(id, flowRunId);
    return flowRunId;
  }

  public async createAnalaysisRunByJupyterKernel(token, flowRunParams) {
    const { json_graph, options } = flowRunParams;
    const prefectDeploymentName = PrefectDeploymentName.ANALYSIS_DATA_FLOW;
    const prefectFlowName = PrefectFlowName.ANALYSIS_DATA_FLOW;
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);

    // get dataset info to pass databaseCode, which is needed for the analysis flow to know which database to connect to when running the analysis
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options["datasetId"]);
    const dataset = isUuid
      ? await portalServerApi.getDataset(options["datasetId"])
      : await portalServerApi.getDatasetByToken(options["datasetId"]);
    const { schemaName, databaseCode } = dataset;
    const cacheId = dataset.cacheId ?? databaseCode;

    // Resolve study by token and save analysis only when tokenStudyCode is provided
    this.strategusAnalysisApi = new StrategusAnalysisApi(token);
    if (options["tokenStudyCode"]) {
      const studyDataset = await portalServerApi.getDatasetByToken(options["tokenStudyCode"]);
      const study = await this.strategusAnalysisApi.getStudyByDatasetId(studyDataset.id);
      if (!study) {
        throw new Error(`Study with token ${options["tokenStudyCode"]} does not exist.`);
      }

      await this.strategusAnalysisApi.saveAnalysis(
        options["tokenStudyCode"],
        options["notebookName"],
        json_graph["analysisSpecification"],
        env.TREX__STRATEGUS_RESULTS_DB_NAME,
        options["mode"],
      );
    }

    const flowRunId = await prefectApi.createFlowRun(
      "jupyter-kernel-dataset-analysis",
      prefectDeploymentName,
      prefectFlowName,
      {
        json_graph,
        options: Object.assign(options, {
          schemaName,
          databaseCode,
          cacheId,
        }),
      },
    );

    console.log(
      `creating auth token for flowrun (PrefectService): ${flowRunId}`,
    );
    await prefectApi.createInputAuthToken(flowRunId);
    Promise.any([
      new Promise(() => {
        setTimeout(
          async () => {
            const msg = "Prefect input authtoken deletion";
            try {
              (await prefectApi.deleteInputAuthToken(flowRunId))
                ? console.log(`${msg} successful`)
                : console.log(`${msg} failed`);
            } catch (error) {
              console.log(`${msg} failed`);
              console.error(error);
            }
          },
          1000 * 60 * 5,
        );
      }),
    ]);

    return flowRunId;
  }

  public async uploadResultsFromStorage(
    token: string,
    {
      tokenStudyCode,
      datasetId,
      analysisSpec,
    }: { tokenStudyCode: string; datasetId: string; analysisSpec?: string },
  ) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const prefectDeploymentName = PrefectDeploymentName.ANALYSIS_DATA_FLOW;
    const prefectFlowName = PrefectFlowName.ANALYSIS_DATA_FLOW;

    const dataset = await portalServerApi.getDataset(datasetId);
    const { databaseCode } = dataset;
    const cacheId = dataset.cacheId ?? databaseCode;

    const STRATEGUS_RESULTS_BUCKET = "strategus-results";
    let storageFileName: string | undefined;

    try {
      const files = await portalServerApi.listFilesFromStrategusResults(
        STRATEGUS_RESULTS_BUCKET,
        tokenStudyCode,
      );

      if (files && files.length > 0) {
        const fileName = files[0].name.split("/").pop();
        storageFileName = fileName;
        console.log(
          `Found storage file for study ${tokenStudyCode}: ${storageFileName}`,
        );
      } else {
        throw new Error(
          `No files found in storage for study: ${tokenStudyCode}. Please upload a results file first.`,
        );
      }
    } catch (error) {
      console.error("Error querying storage for study %s:", tokenStudyCode, error);
      throw new Error(
        `Failed to find results file in storage for study ${tokenStudyCode}: ${error.message}`,
      );
    }

    const flowRunId = await prefectApi.createFlowRun(
      "strategus-analysis-upload-results",
      prefectDeploymentName,
      prefectFlowName,
      {
        json_graph: {},
        options: Object.assign(
          {},
          {
            mode: "upload-results-from-storage",
            databaseCode: env.TREX__STRATEGUS_RESULTS_DB_NAME,
            cacheId,
            tokenStudyCode,
            datasetId,
            storageFileName,
            analysisSpec, // Pass analysisSpec to the flow
          },
        ),
      },
    );

    // Create auth token for the flow to access Supabase Storage
    console.log(
      `creating auth token for flowrun (PrefectService): ${flowRunId}`,
    );
    await prefectApi.createInputAuthToken(flowRunId);
    Promise.any([
      new Promise(() => {
        setTimeout(
          async () => {
            const msg = "Prefect input authtoken deletion";
            try {
              (await prefectApi.deleteInputAuthToken(flowRunId))
                ? console.log(`${msg} successful`)
                : console.log(`${msg} failed`);
            } catch (error) {
              console.log(`${msg} failed`);
              console.error(error);
            }
          },
          1000 * 60 * 5,
        );
      }),
    ]);

    return flowRunId;
  }

  public async dropResultsFromStorage(
    token: string,
    { tokenStudyCode, datasetId }: { tokenStudyCode: string; datasetId: string },
  ) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const prefectDeploymentName = PrefectDeploymentName.ANALYSIS_DATA_FLOW;
    const prefectFlowName = PrefectFlowName.ANALYSIS_DATA_FLOW;

    const dataset = await portalServerApi.getDataset(datasetId);
    const { databaseCode } = dataset;
    const cacheId = dataset.cacheId ?? databaseCode;

    const flowRunId = await prefectApi.createFlowRun(
      "strategus-analysis-drop-results",
      prefectDeploymentName,
      prefectFlowName,
      {
        json_graph: {},
        options: Object.assign(
          {},
          {
            mode: "drop-results",
            databaseCode: env.TREX__STRATEGUS_RESULTS_DB_NAME,
            cacheId,
            tokenStudyCode,
            datasetId,
          },
        ),
      },
    );
    return flowRunId;
  }

  public async getFlowRunState(id: string, token) {
    const prefectApi = new PrefectAPI(token);
    const flowRunState = await prefectApi.getFlowRunState(id);
    return flowRunState;
  }

  public async cancelFlowRun(id: string, token) {
    const prefectApi = new PrefectAPI(token);
    return await prefectApi.cancelFlowRun(id);
  }

  /**
   * The Prefect run for a Strategus run started from a notebook kernel.
   * Throws StrategusFlowRunNotFoundError for an unknown id and for any other
   * kind of run, so these routes never expose or cancel unrelated flow runs.
   */
  private async getStrategusKernelFlowRun(id: string, prefectApi: PrefectAPI) {
    const flowRun = await prefectApi.getFlowRunOrNull(id);
    if (!flowRun || flowRun.parameters?.options?.mode !== "kernel") {
      throw new StrategusFlowRunNotFoundError();
    }
    // The start route creates the run on this deployment.
    const { deploymentId } = await prefectApi.getDeployment(
      PrefectDeploymentName.ANALYSIS_DATA_FLOW,
      PrefectFlowName.ANALYSIS_DATA_FLOW,
    );
    if (flowRun.deployment_id !== deploymentId) {
      throw new StrategusFlowRunNotFoundError();
    }
    return flowRun;
  }

  public async getStrategusFlowRunStatus(id: string, token) {
    const prefectApi = new PrefectAPI(token);
    const flowRun = await this.getStrategusKernelFlowRun(id, prefectApi);
    return {
      flowRunId: flowRun.id,
      name: flowRun.name,
      state: flowRun.state?.type,
      stateName: flowRun.state?.name,
      message: flowRun.state?.message ?? null,
      createdAt: flowRun.created,
      startTime: flowRun.start_time ?? null,
      endTime: flowRun.end_time ?? null,
      // Prefect only updates total_run_time when a run leaves RUNNING.
      durationSeconds: flowRun.estimated_run_time ?? flowRun.total_run_time,
    };
  }

  public async cancelStrategusFlowRun(id: string, token) {
    const prefectApi = new PrefectAPI(token);
    const flowRun = await this.getStrategusKernelFlowRun(id, prefectApi);
    const state = flowRun.state?.type;
    if (FINISHED_FLOW_RUN_STATES.includes(state)) {
      throw new StrategusFlowRunConflictError(state);
    }
    // Already asked to stop; do not ask Prefect again.
    if (state === "CANCELLING") {
      return {
        flowRunId: flowRun.id,
        state,
        status: "Flow run cancellation requested",
      };
    }
    // Prefect answers 200/201 even when it refuses the new state. Decide by the
    // returned state first: a run with no infrastructure (e.g. SCHEDULED) is
    // answered REJECT with state CANCELLED, and a run that became CANCELLING
    // meanwhile is answered REJECT with state CANCELLING. Both are success.
    const result = await prefectApi.cancelFlowRun(flowRun.id);
    const returnedState = result?.state?.type;
    const cancelStarted =
      returnedState === "CANCELLED" || returnedState === "CANCELLING";
    if (!cancelStarted && result?.status && result.status !== "ACCEPT") {
      throw new StrategusFlowRunConflictError(
        state,
        `Flow run could not be cancelled: ${result.details?.reason ?? result.status}`,
      );
    }
    // A run with no process to stop goes straight to CANCELLED; a running one
    // stays CANCELLING until the Prefect runner has stopped it.
    const newState = returnedState ?? "CANCELLING";
    return {
      flowRunId: flowRun.id,
      state: newState,
      status:
        newState === "CANCELLED"
          ? "Flow run cancelled"
          : "Flow run cancellation requested",
    };
  }

  public async removeAnalysisResultsSchema(
    token: string,
    { tokenStudyCode }: { tokenStudyCode: string },
  ) {
    const prefectApi = new PrefectAPI(token);
    const prefectDeploymentName = PrefectDeploymentName.ANALYSIS_DATA_FLOW;
    const prefectFlowName = PrefectFlowName.ANALYSIS_DATA_FLOW;

    const flowRunId = await prefectApi.createFlowRun(
      "strategus-analysis-remove-results-schema",
      prefectDeploymentName,
      prefectFlowName,
      {
        json_graph: {},
        options: {
          mode: "drop-results",
          tokenStudyCode,
        },
      },
    );
    return flowRunId;
  }

  public async createInputAuthToken(flowrunId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    await prefectApi.createInputAuthToken(flowrunId);
  }
  
  public async deleteInputAuthToken(flowrunId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    await prefectApi.deleteInputAuthToken(flowrunId);
  }
}
