import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { strToU8, zipSync } from "fflate";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DcUploadError, findAchillesTables } from "../src/services/DcUploadFiles.ts";
import { DcUploadService } from "../src/services/DcUploadService.ts";
import type { UploadedFile } from "../src/services/uploadChecks.ts";

const DATASET = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const RESULTS = `analysis_id,stratum_1,stratum_2,stratum_3,stratum_4,stratum_5,count_value
0,Synthea synthetic health database,1.7.2,2026-12-10,,,2694
1,,,,,,2694
`;
const DIST =
  `analysis_id,stratum_1,stratum_2,stratum_3,stratum_4,stratum_5,count_value,min_value,max_value,avg_value,stdev_value,median_value,p10_value,p25_value,p75_value,p90_value
0,Synthea,,,,,2694,,,,,,,,,
103,,,,,,2694,0,1,0.00074239049740163326,0.02,0,0,0,0,0
`;
const ANALYSIS =
  `analysis_id,analysis_name,stratum_1_name,stratum_2_name,stratum_3_name,stratum_4_name,stratum_5_name,is_default,category
2,"Persons, by ""gender""
and more",gender_concept_id,"","","","",1,Person
`;
// What R's write.csv makes of the same table: row numbers, quotes, upper case, NA and 1e+05.
const R_RESULTS = `"","ANALYSIS_ID","STRATUM_1","STRATUM_2","STRATUM_3","STRATUM_4","STRATUM_5","COUNT_VALUE"\r
"1",1,NA,NA,NA,NA,NA,1e+05\r
`;

const file = (originalname: string, content: string | Uint8Array, mimetype = ""): UploadedFile => ({
  originalname,
  mimetype,
  buffer: typeof content === "string" ? strToU8(content) : content,
});
const zip = (entries: Record<string, string>) =>
  file("achilles.zip", zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)]))));
const csvs = (results = RESULTS, dist = DIST, analysis = ANALYSIS) => [
  file("a.csv", results),
  file("b.csv", dist),
  file("c.csv", analysis),
];
const CSVS: Record<string, string> = { results: RESULTS, dist: DIST, analysis: ANALYSIS };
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
    prepareUploadedDcResults: () => ({ cacheId: "_ds", resultsSchema: "dc_results", vocabSchemaName: "_v.cdm", fallbackVocabSchemas: ["_w.cdm"] }),
    uploadFile: () => ({}),
    deleteFile: () => ({}),
    getFlowRunsByDataset: () => [{ state_type: "COMPLETED" }],
    createFlowRun: () => "run-1",
    createInputAuthToken: () => ({}),
    getFlowRunState: () => ({ state_type: "SCHEDULED" }),
    createRunInState: () => ({ id: "run-1", state_type: "CANCELLED" }),
    cancelFlowRun: () => ({}),
  };
  const portal = ["getDataset", "prepareUploadedDcResults", "uploadFile", "deleteFile"];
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
const codeOf = async (run: () => unknown) => {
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
    assertEquals([...f.named("uploadFile"), ...f.named("prepareUploadedDcResults"), ...f.named("createFlowRun")], [], code);
  }
  {
    using _none = fakes({ prepareUploadedDcResults: () => Promise.reject(httpError(409)) });
    assertEquals(await codeOf(() => service().upload(DATASET, files(), "a", "t")), "no-vocabulary");
  }
  using down = fakes({ createFlowRun: () => Promise.reject(new Error("prefect down")) });
  await assertRejects(() => service().upload(DATASET, files(), "a", "t"), Error, "prefect down");
  assertEquals(down.named("deleteFile").map(([, file]) => file), ["1.csv", "2.csv", "3.csv"]);
});

test("cancelling an upload works at every stage", async () => {
  const ID = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
  const inState = (state_type: string) => ({ createRunInState: () => ({
      id: "run-1", state_type, parameters: { options: { upload: { nodeId: "n", files: ["1.csv"] } } },
    }),
  });
  {
    // Before the flow started: Prefect returns the cancelled run, and the stored files go.
    using f = fakes({ getFlowRunState: () => ({ state_type: "CANCELLED" }) });
    await assertRejects(() => service().upload(DATASET, files(), "a", "t", ID), Error, "cancelled");
    assertEquals(f.named("deleteFile").length, 3);
    await service().cancel(DATASET, ID, "t");
    // Both must use the same key, or Prefect doesn't connect them.
    assertEquals(f.named("createFlowRun")[0][6], f.named("createRunInState")[0][0].idempotencyKey);
    assertEquals(f.named("cancelFlowRun"), []);
  }
  {
    // The flow never starts, so it can't delete the stored files.
    using f = fakes(inState("SCHEDULED"));
    await service().cancel(DATASET, ID, "t");
    assertEquals(f.named("cancelFlowRun"), [["run-1"]]);
    assertEquals(f.named("deleteFile"), [["n", "1.csv"]]);
  }
  {
    using f = fakes(inState("RUNNING"));
    await service().cancel(DATASET, ID, "t");
    assertEquals(f.named("cancelFlowRun"), [["run-1"]]);
  }
  {
    // The flow is replacing the old results, so the user must hear that it was too late.
    using _f = fakes({ ...inState("RUNNING"), getFlowRunState: () => ({ labels: { "d2e.saving": true } }) });
    await assertRejects(() => service().cancel(DATASET, ID, "t"), Error, "already saved");
  }
});

test("content checks accept R's CSVs and tell damaged, wrong and incomplete files apart", async () => {
  const good = zip({ "a.csv": RESULTS, "b.csv": DIST, "c.csv": ANALYSIS });
  const cases: [string, UploadedFile[]][] = [
    ["no error", csvs(R_RESULTS)],
    ["no error", csvs("\uFEFF" + RESULTS.trimEnd())],
    ["no error", csvs(RESULTS, DIST.split("\n")[0])],
    ["missing", [zip({ "a.csv": RESULTS, "b.csv": DIST })]],
    ["invalid", [zip({ "readme.txt": "hi" })]],
    ["invalid", [...csvs(), file("d.csv", RESULTS)]],
    ["invalid", csvs(`${RESULTS}1,,,,,,many\n`)],
    ["corrupt", [file("a.zip", "not a zip, but long enough to look for one")]],
    ["corrupt", [file("a.zip", good.buffer.subarray(0, 200))]],
    ["corrupt", csvs(`${RESULTS}1,"open,,,,,1\n`)],
  ];
  for (const [i, [expected, upload]] of cases.entries()) {
    assertEquals(await codeOf(() => findAchillesTables(upload)), expected, `case ${i}`);
  }
});
