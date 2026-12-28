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

Deno.test("a run found by both its tag and its old name is returned once", async () => {
  const runs: Run[] = [
    { id: "r1", name: "DQD_db.cdm", tags: [...DQD_TAG, datasetIdTag("ds-a")], datasetId: "ds-a", start_time: "2026-02-01T00:00:00Z" },
  ];

  const { result } = await withPrefect(runs, (api) => api.getFlowRunsByDataset("ds-a", DQD_TAG, "DQD_db.cdm"));

  assertEquals(result.map((r) => r.id), ["r1"]);
});

Deno.test("a tagged run is still found after the dataset's schema is renamed", async () => {
  const runs: Run[] = [
    { id: "r1", name: "DQD_db.old_schema", tags: [...DQD_TAG, datasetIdTag("ds-a")], datasetId: "ds-a", start_time: "2026-02-01T00:00:00Z" },
  ];

  const { result } = await withPrefect(runs, (api) => api.getFlowRunsByDataset("ds-a", DQD_TAG, "DQD_db.new_schema"));

  assertEquals(result.map((r) => r.id), ["r1"]);
});

Deno.test("runs are newest first, and a run not started yet sorts by its expected start", async () => {
  const runs: Run[] = [
    { id: "old", name: "DQD_db.cdm", tags: DQD_TAG, datasetId: "ds-a", start_time: "2026-01-01T00:00:00Z" },
    { id: "scheduled", name: "DQD_db.cdm", tags: [...DQD_TAG, datasetIdTag("ds-a")], datasetId: "ds-a", start_time: null, expected_start_time: "2026-03-01T00:00:00Z" },
    { id: "mid", name: "DQD_db.cdm", tags: [...DQD_TAG, datasetIdTag("ds-a")], datasetId: "ds-a", start_time: "2026-02-01T00:00:00Z" },
  ];

  const { result } = await withPrefect(runs, (api) => api.getFlowRunsByDataset("ds-a", DQD_TAG, "DQD_db.cdm"));

  assertEquals(result.map((r) => r.id), ["scheduled", "mid", "old"]);
});

Deno.test("the lookup asks Prefect for the tagged runs and for the old name, both without cancelled runs", async () => {
  const { bodies } = await withPrefect([], (api) => api.getFlowRunsByDataset("ds-a", DQD_TAG, "DQD_db.cdm"));

  assertEquals(bodies.length, 2);
  assertEquals(bodies[0].flow_runs.tags.all_, [...DQD_TAG, "dataset_id:ds-a"]);
  assertEquals(bodies[0].flow_runs.name, undefined);
  assertEquals(bodies[1].flow_runs.name.any_, ["DQD_db.cdm"]);
  assertEquals(bodies[1].flow_runs.tags.all_, DQD_TAG);
  for (const body of bodies) {
    assertEquals(body.flow_runs.state.type.not_any_, ["CANCELLED", "CANCELLING"]);
  }
});

/** Runs createFlowRun against a fake Prefect and returns the create_flow_run body. */
async function createRunBody(tags?: string[]) {
  let createBody: any;
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/deployments/name/")) {
      return Promise.resolve(Response.json({
        id: "dep-1",
        infrastructure_document_id: null,
        work_pool_name: "process-pool",
        work_queue_name: "default",
      }));
    }
    createBody = JSON.parse(String(init?.body));
    return Promise.resolve(Response.json({ id: "run-1" }));
  }) as typeof fetch;
  try {
    const api = new PrefectAPI("token");
    await (tags
      ? api.createFlowRun("run", "dqd", "dqd", {}, null, tags)
      : api.createFlowRun("run", "dqd", "dqd", {}));
  } finally {
    globalThis.fetch = original;
  }
  return createBody;
}

Deno.test("createFlowRun sends the given tags", async () => {
  const body = await createRunBody([datasetIdTag("ds-a")]);
  assertEquals(body.tags, ["dataset_id:ds-a"]);
});

Deno.test("createFlowRun without tags sends the same body as before", async () => {
  const body = await createRunBody();
  assertEquals(Object.hasOwn(body, "tags"), false);
});
