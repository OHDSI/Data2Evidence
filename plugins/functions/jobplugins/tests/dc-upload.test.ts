import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DataCharacterizationService } from "../src/services/DataCharacterizationService.ts";
import { DcUploadError } from "../src/services/DcUploadFiles.ts";
import { DcUploadService } from "../src/services/DcUploadService.ts";

const DATASET = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const STRATA = "stratum_1,stratum_2,stratum_3,stratum_4,stratum_5";
const CSVS: Record<string, string> = {
  results: `analysis_id,${STRATA},count_value\n1,,,,,,2694\n`,
  dist: `analysis_id,${STRATA},count_value,min_value,max_value,avg_value,stdev_value,median_value,` +
    `p10_value,p25_value,p75_value,p90_value\n103,,,,,,2694,0,1,0.5,0.1,0,0,0,0,0\n`,
  analysis: "analysis_id,analysis_name,stratum_1_name,stratum_2_name,stratum_3_name,stratum_4_name," +
    "stratum_5_name\n1,Number of persons,,,,,\n",
};
// All with one name, as when they come from different folders.
const files = (names = Object.keys(CSVS)) =>
  names.map((name) => ({ originalname: "a file.csv", mimetype: "text/csv", buffer: new TextEncoder().encode(CSVS[name]) }));

const NO_CDM = { id: DATASET, schemaOption: "no_cdm" };
const WITH_CDM = { id: DATASET, schemaOption: "existing_cdm", type: "webapi" };

// deno-lint-ignore no-explicit-any
type Any = any;
const httpError = (status: number) => Object.assign(new Error(`${status}`), { status });

function fakes(over: Record<string, (...args: Any[]) => Any> = {}) {
  const calls: [string, ...Any[]][] = [];
  const defaults: Record<string, (...args: Any[]) => Any> = {
    getDataset: () => NO_CDM,
    prepareNoCdmResults: () => ({ cacheId: "_ds", resultsSchema: "dc_results", vocabSchemaName: "_v.cdm", fallbackVocabSchemas: ["_w.cdm"] }),
    uploadFile: () => ({}),
    deleteFile: () => ({}),
    getFlowRunsByDataset: () => [{ state_type: "COMPLETED" }],
    createFlowRun: () => "run-1",
    createInputAuthToken: () => ({}),
  };
  const portal = ["getDataset", "prepareNoCdmResults", "uploadFile", "deleteFile"];
  const stubs = Object.keys(defaults).map((name) =>
    stub((portal.includes(name) ? PortalServerAPI : PrefectAPI).prototype as Any, name, async (...args: Any[]) => {
      calls.push([name, ...args]);
      return await (over[name] ?? defaults[name])(...args);
    })
  );
  const named = (name: string) => calls.filter(([n]) => n === name).map(([, ...args]) => args);
  return { named, [Symbol.dispose]: () => stubs.forEach((s) => s.restore()) };
}
const service = (status = "clean") => new DcUploadService(() => Promise.resolve({ status } as Any));
const codeOf = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error instanceof DcUploadError ? error.code : `not a DcUploadError: ${error}`;
  }
  return "no error";
};
// startFlow leaves a 5 minute timer behind on purpose.
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

test("a No CDM upload is stored under safe names and loaded into its own cache", async () => {
  using f = fakes();
  assertEquals(await service().upload(DATASET, files(), "alex", "Bearer t"), "run-1");

  const stored = f.named("uploadFile");
  assertEquals(stored.map(([, file]) => file.name), ["1.csv", "2.csv", "3.csv"]);
  const [name, , , { options }, , tags] = f.named("createFlowRun")[0];
  assertEquals([name, tags], [`DC_upload_${DATASET}`, [`dataset_id:${DATASET}`]]);
  assertEquals(options, {
    datasetId: DATASET, cacheId: "_ds", resultsSchema: "dc_results", vocabSchemaName: "_v.cdm", fallbackVocabSchemas: ["_w.cdm"],
    webapiSourceKey: DATASET, uploadedBy: "alex",
    fileNames: ["a file.csv", "a file.csv", "a file.csv"],
    upload: {
      nodeId: stored[0][0],
      files: ["1.csv", "2.csv", "3.csv"],
      tables: { achilles_results: { file: "1.csv" }, achilles_results_dist: { file: "2.csv" }, achilles_analysis: { file: "3.csv" } },
    },
  });
  assertEquals(f.named("createInputAuthToken"), [["run-1"]]);
  assertEquals(f.named("deleteFile"), []);
});

test("an upload counts as the latest run only once it has completed", async () => {
  const run = (id: string, state_type: string, options = {}) => ({ id, state_type, parameters: { options } });
  const latest = async (...runs: Any[]) => {
    using _f = fakes({ getFlowRunsByDataset: () => runs });
    return (await new DataCharacterizationService().getLatestDataCharacterizationFlowRun(DATASET, "t"))?.id;
  };
  const old = run("old", "COMPLETED");
  assertEquals(await latest(run("up", "FAILED", { upload: {} }), old), "old");
  assertEquals(await latest(run("up", "RUNNING", { upload: null }), old), "old");
  assertEquals(await latest(run("up", "COMPLETED", { upload: {} }), old), "up");
  assertEquals(await latest(run("dc", "FAILED"), old), "dc");
  assertEquals(await latest(), undefined);
});

test("a refused or failed upload leaves nothing behind", async () => {
  const refused: [string, () => Promise<string>, Record<string, () => Any>][] = [
    ["type", () => service().upload(DATASET, [], "a", "t"), {}],
    ["blocked", () => service("infected").upload(DATASET, files(), "a", "t"), {}],
    ["scan-unavailable", () => service("unavailable").upload(DATASET, files(), "a", "t"), {}],
    ["missing", () => service().upload(DATASET, files(["results"]), "a", "t"), {}],
    ["dataset-not-found", () => service().upload(DATASET, files(), "a", "t"), { getDataset: () => Promise.reject(httpError(404)) }],
    ["unsupported", () => service().upload(DATASET, files(), "a", "t"), { getDataset: () => WITH_CDM }],
    ["unsupported", () => service().upload(DATASET, files(), "a", "t"), { getDataset: () => ({ ...WITH_CDM, type: "hana__non_omop" }) }],
    ["busy", () => service().upload(DATASET, files(), "a", "t"), { getFlowRunsByDataset: () => [{ state_type: "RUNNING" }] }],
  ];
  for (const [code, run, over] of refused) {
    using f = fakes(over);
    assertEquals(await codeOf(run), code);
    assertEquals([...f.named("uploadFile"), ...f.named("prepareNoCdmResults"), ...f.named("createFlowRun")], [], code);
  }
  {
    using _none = fakes({ prepareNoCdmResults: () => Promise.reject(httpError(409)) });
    assertEquals(await codeOf(() => service().upload(DATASET, files(), "a", "t")), "no-vocabulary");
  }
  using down = fakes({ createFlowRun: () => Promise.reject(new Error("prefect down")) });
  await assertRejects(() => service().upload(DATASET, files(), "a", "t"), Error, "prefect down");
  assertEquals(down.named("deleteFile").map(([, file]) => file), ["1.csv", "2.csv", "3.csv"]);
});
