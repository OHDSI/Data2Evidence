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
    return await new PrefectAPI(token).getLatestFlowRunByTag(cacheTag(cacheId));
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
