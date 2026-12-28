import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { AnalyticsSvcAPI } from "../src/api/AnalyticsAPI.ts";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { datasetIdTag, PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DataCharacterizationService } from "../src/services/DataCharacterizationService.ts";
import { DqdService } from "../src/services/DqdService.ts";

const TOKEN = "Bearer test-token";

/** Replaces prototype methods (and globals) for one test; restores them after. */
async function withStubs(
  stubs: [object, string, unknown][],
  run: () => Promise<void>,
) {
  const originals = stubs.map(([target, key]) => (target as any)[key]);
  stubs.forEach(([target, key, fn]) => ((target as any)[key] = fn));
  try {
    await run();
  } finally {
    stubs.forEach(([target, key], i) => ((target as any)[key] = originals[i]));
  }
}

// Two datasets without a schema: their old runs are both named `<PREFIX>_.`.
const getSchemalessDataset = (datasetId: string) =>
  Promise.resolve({ id: datasetId, databaseCode: "", schemaName: "", dialect: "postgres" });

/** Fake /flow_runs/filter: matches name (any_) and tags (all_) like Prefect. */
function fakePrefect(runs: { id: string; name: string; tags: string[]; datasetId: string }[]) {
  return ((_input: string | URL | Request, init?: RequestInit) => {
    const filter = JSON.parse(String(init?.body)).flow_runs;
    const matched = runs
      .filter((r) => !filter.name || filter.name.any_.includes(r.name))
      .filter((r) => filter.tags.all_.every((t: string) => r.tags.includes(t)))
      .map((r) => ({
        id: r.id,
        start_time: "2026-01-01T00:00:00Z",
        parameters: { options: { datasetId: r.datasetId } },
      }));
    return Promise.resolve(Response.json(matched));
  }) as typeof fetch;
}

Deno.test("DQD: two datasets without a schema each get their own latest run", async () => {
  const tag = ["data_quality_dashboard"];
  const fetchStub = fakePrefect([
    { id: "a-run", name: "DQD_.", tags: tag, datasetId: "ds-a" },
    { id: "b-run", name: "DQD_.", tags: tag, datasetId: "ds-b" },
  ]);

  await withStubs(
    [
      [PortalServerAPI.prototype, "getDataset", getSchemalessDataset],
      [globalThis, "fetch", fetchStub],
    ],
    async () => {
      const service = new DqdService();
      assertEquals((await service.getLatestFlowRunWithoutCohort("ds-a", TOKEN))?.id, "a-run");
      assertEquals((await service.getLatestFlowRunWithoutCohort("ds-b", TOKEN))?.id, "b-run");
    },
  );
});

Deno.test("DC: two datasets without a schema each get their own latest run", async () => {
  const tag = ["data_characterization"];
  const fetchStub = fakePrefect([
    { id: "a-run", name: "DC_.", tags: tag, datasetId: "ds-a" },
    { id: "b-run", name: "DC_.", tags: tag, datasetId: "ds-b" },
  ]);

  await withStubs(
    [
      [PortalServerAPI.prototype, "getDataset", getSchemalessDataset],
      [globalThis, "fetch", fetchStub],
    ],
    async () => {
      const service = new DataCharacterizationService();
      assertEquals((await service.getLatestDataCharacterizationFlowRun("ds-a", TOKEN))?.id, "a-run");
      assertEquals((await service.getLatestDataCharacterizationFlowRun("ds-b", TOKEN))?.id, "b-run");
    },
  );
});

/** Stubs every call the create paths make; returns the tags passed to createFlowRun. */
async function tagsSentOnCreate(create: () => Promise<unknown>) {
  let sentTags: string[] | undefined;
  await withStubs(
    [
      [PortalServerAPI.prototype, "getDataset", (id: string) =>
        Promise.resolve({ id, databaseCode: "db", schemaName: "cdm", dialect: "postgres" })],
      [PrefectAPI.prototype, "getVariableValue", () => Promise.resolve(undefined)],
      [AnalyticsSvcAPI.prototype, "getDatasetPrerequisiteProblems", () => Promise.resolve([])],
      [AnalyticsSvcAPI.prototype, "getCdmVersion", () => Promise.resolve("5.4")],
      [PrefectAPI.prototype, "createFlowRun",
        (_n: string, _d: string, _f: string, _p: object, _s: null, tags?: string[]) => {
          sentTags = tags;
          return Promise.resolve("run-1");
        }],
      [PrefectAPI.prototype, "createInputAuthToken", () => Promise.resolve(true)],
      // The services schedule a 5-minute token cleanup; don't leave it pending.
      [globalThis, "setTimeout", () => 0],
    ],
    async () => {
      await create();
    },
  );
  return sentTags;
}

Deno.test("a new DQD run is tagged with its dataset id", async () => {
  const tags = await tagsSentOnCreate(() =>
    new DqdService().createDataQualityFlowRun({ datasetId: "ds-a" }, TOKEN)
  );
  assertEquals(tags, [datasetIdTag("ds-a")]);
});

Deno.test("a new DC run is tagged with its dataset id", async () => {
  const tags = await tagsSentOnCreate(() =>
    new DataCharacterizationService().createDataCharacterizationFlowRun(
      { datasetId: "ds-a" } as any,
      TOKEN,
    )
  );
  assertEquals(tags, [datasetIdTag("ds-a")]);
});
