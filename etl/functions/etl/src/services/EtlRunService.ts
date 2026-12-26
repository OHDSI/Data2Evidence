import { PrefectAPI } from "../api/PrefectAPI.ts";
import { PrefectDeploymentName, PrefectFlowName } from "../const.ts";
import { PrefectParamsTransformer } from "../utils/DataflowParser.ts";
import { TransformationService } from "./DataTransformationService.ts";

export class MissingRevisionError extends Error {}

export class EtlRunService {
  private readonly dataflowService = new TransformationService();
  private readonly prefectParamsTransformer = new PrefectParamsTransformer();

  public async createFlowrun(id: string, token: string) {
    const revision = await this.dataflowService.getLatestGraphByCanvasId(id);
    if (!revision) throw new MissingRevisionError("ETL revision not found");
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

  async testRun(flow: Parameters<PrefectParamsTransformer["transform"]>[0], token: string) {
    return await new PrefectAPI(token).createFlowRun(
      "Test ETL flow", PrefectDeploymentName.UI_DATA_FLOW, PrefectFlowName.UI_DATA_FLOW,
      this.prefectParamsTransformer.transform(flow, true),
    );
  }
}
