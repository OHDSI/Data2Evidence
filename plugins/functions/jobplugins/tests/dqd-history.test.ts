import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DqdService } from "../src/services/DqdService.ts";

const TOKEN = "Bearer test-token";

type Run = { id: string; state_type: string; cohortDefinitionId?: string };

/** Prefect returns artifacts with the payload as a JSON string in `data`. */
const dqdArtifact = (
  runId: string,
  cdmReleaseDate: string,
  failed: number,
  checkResults: { cdmTableName: string; failed: number }[] = [],
) => ({
  flow_run_id: runId,
  task_run_id: "task",
  data: JSON.stringify({
    Metadata: [{ cdmReleaseDate }],
    Overview: {
      countOverallFailed: [failed],
      countFailedCompleteness: [1],
      countFailedConformance: [2],
      countFailedPlausibility: [3],
    },
    CheckResults: checkResults,
  }),
});

/** Stubs the dataset, the dataset's runs and their artifacts for one test. */
async function withRuns(
  runs: Run[],
  artifacts: object[],
  run: () => Promise<void>,
): Promise<{ artifactCalls: string[][] }> {
  const artifactCalls: string[][] = [];
  const stubs: [object, string, unknown][] = [
    [PortalServerAPI.prototype, "getDataset", () =>
      Promise.resolve({ databaseCode: "db", schemaName: "cdm" })],
    [PrefectAPI.prototype, "getFlowRunsByDataset", () =>
      Promise.resolve(runs.map((r) => ({
        id: r.id,
        state_type: r.state_type,
        parameters: { options: { datasetId: "ds-a", cohortDefinitionId: r.cohortDefinitionId } },
      })))],
    [PrefectAPI.prototype, "getFlowRunsArtifacts", (ids: string[]) => {
      artifactCalls.push(ids);
      return Promise.resolve(artifacts.filter((a: any) => ids.includes(a.flow_run_id)));
    }],
  ];
  const originals = stubs.map(([t, k]) => (t as any)[k]);
  stubs.forEach(([t, k, fn]) => ((t as any)[k] = fn));
  try {
    await run();
  } finally {
    stubs.forEach(([t, k], i) => ((t as any)[k] = originals[i]));
  }
  return { artifactCalls };
}

Deno.test("history reads the JSON in each artifact's data, oldest release first", async () => {
  await withRuns(
    [{ id: "r2", state_type: "COMPLETED" }, { id: "r1", state_type: "COMPLETED" }],
    [dqdArtifact("r2", "2026-06-01", 12), dqdArtifact("r1", "2026-01-01", 30)],
    async () => {
      const history = await new DqdService().getDataQualityHistory("ds-a", TOKEN);
      assertEquals(history, [
        { cdmReleaseDate: "2026-01-01", failed: 30 },
        { cdmReleaseDate: "2026-06-01", failed: 12 },
      ]);
    },
  );
});

Deno.test("history by category reads the failed counts per category", async () => {
  await withRuns(
    [{ id: "r1", state_type: "COMPLETED" }],
    [dqdArtifact("r1", "2026-01-01", 6)],
    async () => {
      const history = await new DqdService().getDataQualityHistoryByCategory("ds-a", TOKEN);
      assertEquals(history, [{
        cdmReleaseDate: "2026-01-01",
        failed: { completeness: 1, conformness: 2, plausibility: 3 },
      }]);
    },
  );
});

Deno.test("history by domain adds up the failed checks of each table", async () => {
  await withRuns(
    [{ id: "r1", state_type: "COMPLETED" }],
    [dqdArtifact("r1", "2026-01-01", 3, [
      { cdmTableName: "PERSON", failed: 1 },
      { cdmTableName: "PERSON", failed: 1 },
      { cdmTableName: "PERSON", failed: 0 },
      { cdmTableName: "DEATH", failed: 1 },
    ])],
    async () => {
      const history = await new DqdService().getDataQualityHistoryByDomain("ds-a", TOKEN);
      assertEquals(history, [{ cdmReleaseDate: "2026-01-01", failed: { PERSON: 2, DEATH: 1 } }]);
    },
  );
});

Deno.test("history leaves out cohort runs and runs that did not complete", async () => {
  const { artifactCalls } = await withRuns(
    [
      { id: "whole", state_type: "COMPLETED" },
      { id: "cohort", state_type: "COMPLETED", cohortDefinitionId: "42" },
      { id: "running", state_type: "RUNNING" },
    ],
    [
      dqdArtifact("whole", "2026-01-01", 30),
      dqdArtifact("cohort", "2026-01-01", 2),
      dqdArtifact("running", "2026-01-01", 1),
    ],
    async () => {
      const history = await new DqdService().getDataQualityHistory("ds-a", TOKEN);
      assertEquals(history, [{ cdmReleaseDate: "2026-01-01", failed: 30 }]);
    },
  );
  assertEquals(artifactCalls, [["whole"]]);
});

Deno.test("history skips an artifact whose data is not DQD JSON", async () => {
  await withRuns(
    [{ id: "r1", state_type: "COMPLETED" }, { id: "r2", state_type: "COMPLETED" }],
    [
      dqdArtifact("r1", "2026-01-01", 30),
      { flow_run_id: "r2", task_run_id: "task", data: "not json" },
    ],
    async () => {
      const history = await new DqdService().getDataQualityHistory("ds-a", TOKEN);
      assertEquals(history, [{ cdmReleaseDate: "2026-01-01", failed: 30 }]);
    },
  );
});

Deno.test("history with no completed runs is empty and does not ask for artifacts", async () => {
  const { artifactCalls } = await withRuns([], [], async () => {
    assertEquals(await new DqdService().getDataQualityHistory("ds-a", TOKEN), []);
  });
  assertEquals(artifactCalls, []);
});

/** Artifact the DC flow writes after exportToAres. */
const aresArtifact = (runId: string, cdmReleaseDate: string, records: [string, number][]) => ({
  flow_run_id: runId,
  task_run_id: "task",
  data: JSON.stringify({
    exportToAres: {
      cdmReleaseDate,
      "records-by-domain": records.map(([domain, countRecords]) => ({ domain, countRecords })),
    },
  }),
});

Deno.test("domain continuity reads DC runs by the DC tag and old DC name, and is empty without DC runs", async () => {
  let lookup: unknown[] = [];
  let continuity: unknown;
  const original = PrefectAPI.prototype.getFlowRunsByDataset;
  const originalGetDataset = PortalServerAPI.prototype.getDataset;
  PortalServerAPI.prototype.getDataset = () =>
    Promise.resolve({ databaseCode: "db", schemaName: "cdm" }) as any;
  PrefectAPI.prototype.getFlowRunsByDataset = (...args: unknown[]) => {
    lookup = args;
    return Promise.resolve([]);
  };
  try {
    continuity = await new DqdService().getDatasetDomainContinuity("ds-a", TOKEN);
  } finally {
    PrefectAPI.prototype.getFlowRunsByDataset = original;
    PortalServerAPI.prototype.getDataset = originalGetDataset;
  }
  assertEquals(lookup, ["ds-a", ["data_characterization"], "DC_db.cdm"]);
  assertEquals(continuity, []);
});

Deno.test("domain continuity merges record counts per domain across runs", async () => {
  await withRuns(
    [{ id: "r1", state_type: "COMPLETED" }, { id: "r2", state_type: "COMPLETED" }],
    [
      // Newest first, as Prefect may return them; the later run adds a domain.
      aresArtifact("r2", "20260601", [["Condition", 12], ["Drug", 5]]),
      aresArtifact("r1", "20260101", [["Condition", 10]]),
      { flow_run_id: "r2", task_run_id: "task", data: JSON.stringify({ error: true }) },
    ],
    async () => {
      const continuity = await new DqdService().getDatasetDomainContinuity("ds-a", TOKEN);
      assertEquals(continuity, [
        {
          domain: "Condition",
          records: [
            { cdmReleaseDate: "2026-01-01", count: 10 },
            { cdmReleaseDate: "2026-06-01", count: 12 },
          ],
        },
        { domain: "Drug", records: [{ cdmReleaseDate: "2026-06-01", count: 5 }] },
      ]);
    },
  );
});
