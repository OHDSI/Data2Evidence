import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { PrefectAPI } from "../api/PrefectAPI.ts";

/** A dataset's DQD or DC runs; older runs are found by `<prefix>_<databaseCode>.<schemaName>`. */
export async function getDatasetFlowRuns(
  datasetId: string,
  flowRunNamePrefix: string,
  tags: string[],
  portalServerApi: PortalServerAPI,
  prefectApi: PrefectAPI
) {
  const { databaseCode, schemaName } = await portalServerApi.getDataset(
    datasetId
  );
  return await prefectApi.getFlowRunsByDataset(
    datasetId,
    tags,
    `${flowRunNamePrefix}_${databaseCode}.${schemaName}`
  );
}
