import client from "../axios/request";

export async function listDashboardNames(datasetId: string): Promise<Set<string>> {
  const { data } = await client.get<unknown>("/d2e/system-portal/dataset/dashboard-codes", {
    params: { datasetId, type: "cohort" },
  });
  if (!Array.isArray(data)) throw new Error("Unable to load the dashboards of this data source");
  return new Set(data.map((dashboard: { name?: string } | null) => dashboard?.name ?? ""));
}
