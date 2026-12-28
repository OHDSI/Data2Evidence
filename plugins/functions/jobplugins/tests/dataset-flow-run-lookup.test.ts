import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { AnalyticsSvcAPI } from "../src/api/AnalyticsAPI.ts";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { datasetIdTag, PrefectAPI } from "../src/api/PrefectAPI.ts";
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
