import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DqdService } from "../src/services/DqdService.ts";

const originalPollFlowRunCompletion =
  PrefectAPI.prototype.pollFlowRunCompletion;
const originalGetFlowRunsArtifactsByFlowRunId =
  PrefectAPI.prototype.getFlowRunsArtifactsByFlowRunId;

/**
 * DqdService constructs its own PrefectAPI rather than taking one, so the
 * doubles go on the prototype; restore them however the test ends.
 */
async function withArtifact(
  artifact: unknown,
  run: () => Promise<void>,
  flowRunTiming: {
    startTime?: string | null;
    endTime?: string | null;
    totalRunTime?: number | null;
  } = {},
): Promise<void> {
  PrefectAPI.prototype.pollFlowRunCompletion = () =>
    Promise.resolve({
      flowRunId: "completed-flow-run",
      startTime: undefined,
      endTime: undefined,
      totalRunTime: undefined,
      ...flowRunTiming,
    });
  PrefectAPI.prototype.getFlowRunsArtifactsByFlowRunId = () =>
    Promise.resolve([{ data: JSON.stringify(artifact) }]);
  try {
    await run();
  } finally {
    PrefectAPI.prototype.pollFlowRunCompletion = originalPollFlowRunCompletion;
    PrefectAPI.prototype.getFlowRunsArtifactsByFlowRunId =
      originalGetFlowRunsArtifactsByFlowRunId;
  }
}

Deno.test("getDataQualityOverview falls back to the artifact's timing when the Prefect flow run has none", async () => {
  await withArtifact(
    {
      startTimestamp: ["2026-08-18 01:02:03"],
      endTimestamp: ["2026-08-18 03:02:03"],
      executionTime: ["2 hours"],
      executionTimeSeconds: [7200],
      Overview: {},
      CheckResults: [],
    },
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );

      assertEquals(result?.timing, {
        startTimestamp: "2026-08-18 01:02:03",
        endTimestamp: "2026-08-18 03:02:03",
        executionTimeSeconds: 7200,
      });
      // Exact seconds win, so the rounded string is not sent.
      assertEquals(Object.hasOwn(result!.timing!, "executionTime"), false);
    },
  );
});

Deno.test("getDataQualityOverview sends the artifact's rounded string when no seconds exist anywhere", async () => {
  await withArtifact(
    {
      startTimestamp: ["2026-08-18 01:02:03"],
      endTimestamp: ["2026-08-18 03:02:03"],
      executionTime: ["2 hours"],
      Overview: {},
      CheckResults: [],
    },
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );

      assertEquals(result?.timing, {
        startTimestamp: "2026-08-18 01:02:03",
        endTimestamp: "2026-08-18 03:02:03",
        executionTime: "2 hours",
      });
    },
  );
});

Deno.test("getDataQualityOverview adds DQD run metadata to the existing overview response", async () => {
  await withArtifact(
    {
      Metadata: [{ cdmReleaseDate: "2026-08-01", dqdVersion: "2.8.0" }],
      Overview: {},
      CheckResults: [],
    },
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );

      assertEquals(result?.dqdVersion, "2.8.0");
      assertEquals(Object.hasOwn(result!, "total"), true);
      assertEquals(Object.hasOwn(result!, "validation"), true);
      assertEquals(Object.hasOwn(result!, "verification"), true);
    },
  );
});

Deno.test("getDataQualityOverview omits metadata keys when an older artifact does not contain them", async () => {
  await withArtifact(
    {
      Metadata: [{ cdmReleaseDate: "2026-08-01" }],
      Overview: {},
      CheckResults: [],
    },
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );

      assertEquals(Object.keys(result!).sort(), [
        "total",
        "validation",
        "verification",
      ]);
    },
  );
});

const artifactWithTiming = {
  startTimestamp: ["2026-08-18 01:02:03"],
  endTimestamp: ["2026-08-18 01:03:31"],
  executionTime: ["1 mins"],
  Overview: {},
  CheckResults: [],
};

Deno.test("getDataQualityOverview takes timing from the Prefect flow run, not the rounded artifact", async () => {
  await withArtifact(
    artifactWithTiming,
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );
      assertEquals(result?.timing, {
        startTimestamp: "2026-08-18T09:02:03.100000+00:00",
        endTimestamp: "2026-08-18T09:03:31.200000+00:00",
        executionTimeSeconds: 88.1,
      });
    },
    {
      startTime: "2026-08-18T09:02:03.100000+00:00",
      endTime: "2026-08-18T09:03:31.200000+00:00",
      totalRunTime: 88.1,
    },
  );
});

Deno.test("getDataQualityOverview derives seconds from start and end when total_run_time is 0", async () => {
  await withArtifact(
    artifactWithTiming,
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );
      assertEquals(result?.timing?.executionTimeSeconds, 88);
    },
    {
      startTime: "2026-08-18T09:02:03+00:00",
      endTime: "2026-08-18T09:03:31+00:00",
      totalRunTime: 0,
    },
  );
});

Deno.test("getDataQualityOverview falls back to the artifact per key when Prefect values are null", async () => {
  await withArtifact(
    artifactWithTiming,
    async () => {
      const result = await new DqdService().getDataQualityOverview(
        "requested-flow-run",
        "Bearer test-token",
      );
      assertEquals(result?.timing, {
        startTimestamp: "2026-08-18T09:02:03+00:00",
        endTimestamp: "2026-08-18 01:03:31",
        executionTime: "1 mins",
      });
    },
    { startTime: "2026-08-18T09:02:03+00:00", endTime: null, totalRunTime: null },
  );
});
