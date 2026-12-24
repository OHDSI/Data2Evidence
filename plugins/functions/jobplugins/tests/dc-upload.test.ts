import "./_setup.ts";
import { Buffer } from "node:buffer";
import { Readable } from "node:stream";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { findHandlerChain } from "../../_shared/testing/router-helpers.ts";
import { AnalyticsSvcAPI } from "../src/api/AnalyticsAPI.ts";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DataCharacterizationController } from "../src/controllers/DataCharacterizationController.ts";
import { DataCharacterizationService } from "../src/services/DataCharacterizationService.ts";
import { DcUploadError, maxDcUploadBytes } from "../src/services/DcUploadFiles.ts";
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
const WITH_CDM = {
  id: DATASET, schemaOption: "existing_cdm", type: "webapi", dialect: "postgres", databaseCode: "pg", cacheId: "_c",
  vocabSchemaName: "vocab", resultsSchemaName: "Cdm_Results",
};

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
    getVariableValue: () => undefined,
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
    datasetId: DATASET, cacheId: "_ds", resultsSchema: "dc_results", vocabSchemaName: "_v.cdm", fallbackVocabSchemas: ["_w.cdm"], databaseCode: "",
    isNoCdm: true, useSourceConnection: false, webapiSourceKey: DATASET, uploadedBy: "alex",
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

test("a non-OMOP HANA upload is loaded into its own cache, not into HANA", async () => {
  using f = fakes({ getDataset: () => ({ ...WITH_CDM, type: "hana__non_omop", dialect: "hana" }) });
  await service().upload(DATASET, files(), "alex", "t");
  const { cacheId, databaseCode, isNoCdm, useSourceConnection } = f.named("createFlowRun")[0][3].options;
  assertEquals([cacheId, databaseCode, isNoCdm, useSourceConnection], ["_ds", "", true, false]);
});

test("with a CDM the results go where a normal run writes", async () => {
  using f = fakes({ getDataset: () => WITH_CDM });
  await service().upload(DATASET, files(), "alex", "t");
  const { upload: _u, fileNames: _f, ...options } = f.named("createFlowRun")[0][3].options;
  assertEquals(options, {
    datasetId: DATASET, databaseCode: "pg", cacheId: "_c", resultsSchema: "Cdm_Results", vocabSchemaName: "vocab",
    useSourceConnection: true, webapiSourceKey: DATASET, uploadedBy: "alex",
  });
  assertEquals(f.named("prepareNoCdmResults"), []);
});

test("a HANA upload goes straight to the results schema that Atlas reads", async () => {
  for (const type of ["hana__omop", "webapi"]) {
    using f = fakes({
      getDataset: () => ({ ...WITH_CDM, type, dialect: "hana", databaseCode: "H", cacheId: "H", resultsSchemaName: "CDM_RESULTS" }),
      getVariableValue: () => "true",
    });
    await service().upload(DATASET, files(), "alex", "t");
    const { resultsSchema, vocabSchemaName, useSourceConnection, webapiSourceKey } = f.named("createFlowRun")[0][3].options;
    assertEquals([resultsSchema, vocabSchemaName, useSourceConnection, webapiSourceKey], ["CDM_RESULTS", "vocab", true, DATASET]);
  }
});

test("on the cache the vocabulary is in the CDM schema", async () => {
  using f = fakes({ getDataset: () => ({ ...WITH_CDM, dialect: "databricks", schemaName: "cdm" }) });
  await service().upload(DATASET, files(), "alex", "t");
  const { useSourceConnection, vocabSchemaName } = f.named("createFlowRun")[0][3].options;
  assertEquals([useSourceConnection, vocabSchemaName], [false, "_c.cdm"]);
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

test("a load whose worker was killed does not block uploads forever", async () => {
  const start_time = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  using _f = fakes({ getFlowRunsByDataset: () => [{ state_type: "RUNNING", start_time }] });
  assertEquals(await service().upload(DATASET, files(), "alex", "t"), "run-1");
});

test("the report charts use the vocabulary the flow chose", async () => {
  const run = { parameters: { options: { cacheId: "_ds", resultsSchema: "dc_results", datasetId: DATASET, vocabSchemaName: "_v.cdm" } } };
  const used = async (labels?: object) => {
    using _run = stub(PrefectAPI.prototype as Any, "getFlowRun", () => Promise.resolve({ ...run, labels }));
    using get = stub(AnalyticsSvcAPI.prototype as Any, "getDataCharacterizationResults", () => Promise.resolve([]));
    await new DataCharacterizationService().getDataCharacterizationResults("run", "person", "t");
    return get.calls[0].args[4];
  };
  assertEquals(await used({ "d2e.vocabSchemaName": "_w.cdm" }), "_w.cdm");
  assertEquals(await used(), "_v.cdm");
});

test("nothing is stored or prepared when the upload is refused", async () => {
  const refused: [string, () => Promise<string>, Record<string, () => Any>][] = [
    ["type", () => service().upload(DATASET, [], "a", "t"), {}],
    ["blocked", () => service("infected").upload(DATASET, files(), "a", "t"), {}],
    ["scan-unavailable", () => service("unavailable").upload(DATASET, files(), "a", "t"), {}],
    ["missing", () => service().upload(DATASET, files(["results"]), "a", "t"), {}],
    ["dataset-not-found", () => service().upload(DATASET, files(), "a", "t"), { getDataset: () => Promise.reject(httpError(404)) }],
    ["unsupported", () => service().upload(DATASET, files(), "a", "t"), { getDataset: () => ({ ...WITH_CDM, type: "omop" }) }],
    ["busy", () => service().upload(DATASET, files(), "a", "t"), { getFlowRunsByDataset: () => [{ state_type: "RUNNING" }] }],
  ];
  for (const [code, run, over] of refused) {
    using f = fakes(over);
    assertEquals(await codeOf(run), code);
    assertEquals([...f.named("uploadFile"), ...f.named("prepareNoCdmResults"), ...f.named("createFlowRun")], [], code);
  }
  using _none = fakes({ prepareNoCdmResults: () => Promise.reject(httpError(409)) });
  assertEquals(await codeOf(() => service().upload(DATASET, files(), "a", "t")), "no-vocabulary");
});

test("the stored files are deleted when the flow cannot start", async () => {
  using f = fakes({ createFlowRun: () => Promise.reject(new Error("prefect down")) });
  await assertRejects(() => service().upload(DATASET, files(), "a", "t"), Error, "prefect down");
  assertEquals(f.named("deleteFile").map(([, file]) => file), ["1.csv", "2.csv", "3.csv"]);
});

test("a vocabulary rebuild has no files and is only for No CDM datasets", async () => {
  {
    using f = fakes();
    await service().rebuildVocabulary(DATASET, "t");
    assertEquals(f.named("createFlowRun")[0][3].options.upload, null);
  }
  using _cdm = fakes({ getDataset: () => WITH_CDM });
  assertEquals(await codeOf(() => service().rebuildVocabulary(DATASET, "t")), "unsupported");
});

async function post(controller: DataCharacterizationController, contents: (string | Uint8Array)[], username?: string) {
  const parts = contents.flatMap((content, i) => [
    Buffer.from(`--b\r\nContent-Disposition: form-data; name="files"; filename="${i}.csv"\r\nContent-Type: text/csv\r\n\r\n`),
    Buffer.from(content as Uint8Array),
    Buffer.from("\r\n"),
  ]);
  const body = Buffer.concat([...parts, Buffer.from("--b--\r\n")]);
  const req = Object.assign(Readable.from([body]), {
    method: "POST",
    query: { datasetId: DATASET },
    username,
    headers: { authorization: "Bearer t", "content-type": "multipart/form-data; boundary=b", "content-length": String(body.length) },
  });
  const handlers = findHandlerChain(controller.router, "post", "/upload");
  return await new Promise<[number, Any]>((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json: (data: unknown) => resolve([res.statusCode, data]),
      send: (data: unknown) => resolve([res.statusCode, data]),
    };
    let i = 0;
    const next = () => Promise.resolve(handlers[i++](req, res, next)).catch(reject);
    next();
  });
}

test("POST /upload takes up to three files and answers the run id or the error", async () => {
  const received: string[][] = [];
  const controller = new DataCharacterizationController({
    upload: (_id: string, uploaded: { originalname: string }[]) => {
      received.push(uploaded.map((file) => file.originalname));
      return Promise.resolve("run-1");
    },
  } as Any);
  assertEquals(await post(controller, ["a", "b", "c"], "alex"), [201, { flowRunId: "run-1" }]);
  assertEquals(received, [["0.csv", "1.csv", "2.csv"]]);
  assertEquals((await post(controller, ["a", "b", "c", "d"], "alex"))[1].code, "type");
  assertEquals((await post(controller, [new Uint8Array(maxDcUploadBytes + 1)], "alex"))[0], 413);
  assertEquals((await post(controller, ["a"]))[0], 401);

  const failing = new DataCharacterizationController({
    upload: () => Promise.reject(new DcUploadError("missing", ["achilles_analysis"])),
  } as Any);
  assertEquals(await post(failing, ["a"], "alex"), [400, {
    code: "missing", message: "Some Achilles tables are missing.", missing: ["achilles_analysis"],
  }]);
});
