import { PrefectAPI } from "../api/PrefectAPI.ts";
import {
  FlowRunState,
  FLOW_RUN_STATE_TYPES,
  PrefectDeploymentName,
  PrefectFlowName,
} from "../const.ts";
import {
  ICreateCachedbFileFlowRunDto
} from "../types.ts";

const cacheTag = (cacheId: string) => `cache:${cacheId}`;

const terminalStates = [
  FLOW_RUN_STATE_TYPES.COMPLETED,
  FLOW_RUN_STATE_TYPES.FAILED,
  FLOW_RUN_STATE_TYPES.CRASHED,
  FLOW_RUN_STATE_TYPES.CANCELLED,
];

export class CachedbService {
  public async createCachedbFileFlowRun(
    createCachedbFileFlowRunDto: ICreateCachedbFileFlowRunDto,
    token: string,
    // Latest run the caller saw, null for none. Callers that saw the same one
    // share a single new run instead of writing the same cache concurrently.
    previousFlowRunId?: string | null
  ) {
    const prefectApi = new PrefectAPI(token);
    const { cacheId } = createCachedbFileFlowRunDto;
    const flowName = PrefectFlowName.CACHEDB_CREATE_FILE;
    const deploymentName = PrefectDeploymentName.CACHEDB_CREATE_FILE;
    const parameters = { options: createCachedbFileFlowRunDto };
    const flowRunId = await prefectApi.createFlowRun(
      "Run cachedb file creation",
      deploymentName,
      flowName,
      parameters,
      null,
      {
        tags: [cacheTag(cacheId)],
        ...(previousFlowRunId !== undefined
          ? { idempotencyKey: `${cacheTag(cacheId)}:${previousFlowRunId ?? "first"}` }
          : {}),
      }
    );
    return { flowRunId };
  }

  public async getLatestFlowRun(cacheId: string, token: string) {
    const prefect = new PrefectAPI(token);
    const tag = cacheTag(cacheId);
    const latest = await prefect.getLatestFlowRunByTag(tag);
    if (!latest) return null;
    const state = latest.state?.type ?? latest.state_type ?? latest.state?.name;
    if (!terminalStates.includes(state?.toUpperCase())) return latest;

    // Manual builds can overlap. Filter in Prefect so an older writer cannot
    // disappear behind a page of newer completed runs.
    return (await prefect.getLatestFlowRunByTag(tag, terminalStates)) ?? latest;
  }

  public async getFlowRunResults(flowRunId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    const flowRun: FlowRunState = await prefectApi.getFlowRun(flowRunId);
    return flowRun;
  }

  public async getCompletedFlowRunId(flowRunId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    const completedFlowRun = await prefectApi.pollFlowRunCompletion(flowRunId);
    return completedFlowRun.flowRunId;
  }
}
