import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { datasetIdTag, PrefectAPI } from "../src/api/PrefectAPI.ts";

const DQD_TAG = ["data_quality_dashboard"];

type Run = {
  id: string;
  name: string;
  tags: string[];
  datasetId?: string;
  start_time?: string | null;
  expected_start_time?: string | null;
};

/**
 * Fakes Prefect's /flow_runs/filter over `runs`: matches on name (any_) and
 * tags (all_) the way Prefect does. Returns the request bodies it received.
 */
async function withPrefect<T>(
  runs: Run[],
  call: (api: PrefectAPI) => Promise<T>,
): Promise<{ result: T; bodies: any[] }> {
  const bodies: any[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    const filter = body.flow_runs;
    const matched = runs
      .filter((r) => !filter.name || filter.name.any_.includes(r.name))
      .filter((r) => filter.tags.all_.every((t: string) => r.tags.includes(t)))
      .map((r) => ({
        id: r.id,
        name: r.name,
        tags: r.tags,
        start_time: r.start_time ?? null,
        expected_start_time: r.expected_start_time ?? null,
        parameters: { options: { datasetId: r.datasetId } },
      }));
    return Promise.resolve(Response.json(matched));
  }) as typeof fetch;
  try {
    const result = await call(new PrefectAPI("token"));
    return { result, bodies };
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("two datasets without a schema share the old run name but each finds only its own runs", async () => {
  const runs: Run[] = [
    { id: "a-old", name: "DQD_.", tags: DQD_TAG, datasetId: "ds-a", start_time: "2026-01-01T00:00:00Z" },
    { id: "b-old", name: "DQD_.", tags: DQD_TAG, datasetId: "ds-b", start_time: "2026-01-02T00:00:00Z" },
    { id: "a-new", name: "DQD_.", tags: [...DQD_TAG, datasetIdTag("ds-a")], datasetId: "ds-a", start_time: "2026-02-01T00:00:00Z" },
    { id: "b-new", name: "DQD_.", tags: [...DQD_TAG, datasetIdTag("ds-b")], datasetId: "ds-b", start_time: "2026-02-02T00:00:00Z" },
  ];

  const a = await withPrefect(runs, (api) => api.getFlowRunsByDataset("ds-a", DQD_TAG, "DQD_."));
  const b = await withPrefect(runs, (api) => api.getFlowRunsByDataset("ds-b", DQD_TAG, "DQD_."));

  assertEquals(a.result.map((r) => r.id), ["a-new", "a-old"]);
  assertEquals(b.result.map((r) => r.id), ["b-new", "b-old"]);
});
