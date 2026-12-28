import "./_setup.ts";
import { Buffer } from "node:buffer";
import { Readable } from "node:stream";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import { findHandlerChain } from "../../_shared/testing/router-helpers.ts";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { DqdController } from "../src/controllers/DqdController.ts";
import {
  checkDqdFile,
  DqdUploadError,
  DqdUploadService,
  maxDqdUploadBytes,
  parseDqdResult,
} from "../src/services/DqdUploadService.ts";

const DATASET = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const NO_CDM_DATASET = { id: DATASET, schemaOption: "no_cdm" };
const UPLOADER = { username: "alex", id: "sub-1" };
// A real DQD row shape, trimmed.
const ROW = {
  checkName: "isRequired",
  cdmTableName: "PERSON",
  category: "Conformance",
  subcategory: "Relational",
  context: "Verification",
  checkLevel: "FIELD",
  failed: 1,
  passed: 0,
  isError: 0,
  notApplicable: 0,
};
const REPORT = {
  CheckResults: [ROW],
  Overview: {
    countOverallFailed: [1],
    countFailedCompleteness: [0],
    countFailedConformance: [1],
    countFailedPlausibility: [0],
  },
  Metadata: [{ cdmReleaseDate: "2019-05-25", dqdVersion: "2.6.0" }],
};
const bytes = (text: string) => new TextEncoder().encode(text);
const file = (text = JSON.stringify(REPORT), originalname = "dqd_results.json", mimetype = "application/json") => ({
  originalname,
  mimetype,
  buffer: bytes(text),
});
const codeOf = async (run: () => unknown) => {
  try {
    await run();
  } catch (error) {
    return error instanceof DqdUploadError ? error.code : `not a DqdUploadError: ${error}`;
  }
  return "no error";
};

Deno.test("file checks follow the design's order: type, size, empty, name", async () => {
  assertEquals(await codeOf(() => checkDqdFile(undefined)), "type");
  assertEquals(await codeOf(() => checkDqdFile(file("{}", "dqd_results.pdf"))), "type");
  assertEquals(await codeOf(() => checkDqdFile(file("{}", "dqd_results.json", "text/html"))), "type");
  const big = { ...file(), buffer: new Uint8Array(maxDqdUploadBytes + 1) };
  assertEquals(await codeOf(() => checkDqdFile({ ...big, originalname: "dqd#big.json" })), "size");
  assertEquals(await codeOf(() => checkDqdFile(file("", "dqd#empty.json"))), "empty");
  assertEquals(await codeOf(() => checkDqdFile(file("{}", "dqd#results(final).json"))), "name");
  assertEquals(await codeOf(() => checkDqdFile(file("{}", "dqd results_v2-final.JSON", "application/octet-stream"))), "no error");
});

Deno.test("content checks tell a corrupted file from one that isn't DQD output", async () => {
  assertEquals(await codeOf(() => parseDqdResult(bytes("{"))), "corrupt");
  assertEquals(await codeOf(() => parseDqdResult(new Uint8Array([0xff, 0xfe, 0x7b]))), "corrupt");
  const invalid = [
    {},
    [],
    { ...REPORT, CheckResults: [] },
    { ...REPORT, Overview: undefined },
    { ...REPORT, Overview: {} },
    { ...REPORT, Overview: { ...REPORT.Overview, countOverallFailed: 1 } },
    { ...REPORT, Overview: { ...REPORT.Overview, countFailedPlausibility: ["0"] } },
    { ...REPORT, Metadata: [] },
    { ...REPORT, Metadata: [{ cdmReleaseDate: "not a date" }] },
    { ...REPORT, Metadata: [{ cdmReleaseDate: "2019-05-25", dqdVersion: 2 }] },
    { ...REPORT, CheckResults: [null] },
    { ...REPORT, CheckResults: [{ ...ROW, checkName: " " }] },
    { ...REPORT, CheckResults: [{ ...ROW, cdmTableName: null }] },
    { ...REPORT, CheckResults: [{ ...ROW, category: "Other" }] },
    { ...REPORT, CheckResults: [{ ...ROW, context: "Other" }] },
    { ...REPORT, CheckResults: [{ ...ROW, failed: "1" }] },
    { ...REPORT, CheckResults: [{ ...ROW, isError: 2 }] },
    { ...REPORT, CheckResults: [{ ...ROW, severity: 3 }] },
  ];
  for (const data of invalid) {
    assertEquals(await codeOf(() => parseDqdResult(bytes(JSON.stringify(data)))), "invalid", JSON.stringify(data));
  }
  const { passed: _p, isError: _e, notApplicable: _n, subcategory: _s, ...minimal } = ROW;
  const text = JSON.stringify({ ...REPORT, CheckResults: [ROW, minimal] });
  assertEquals(parseDqdResult(bytes(text)), text);
});

Deno.test("upload stores the file as a completed DQD run tagged with the dataset and uploader", async () => {
  using _dataset = stub(PortalServerAPI.prototype, "getDataset", () => Promise.resolve(NO_CDM_DATASET));
  using store = stub(PrefectAPI.prototype, "createCompletedRunWithArtifact", () => Promise.resolve("run-1"));
  const service = new DqdUploadService(() => Promise.resolve({ status: "clean" }));

  assertEquals(await service.upload(DATASET, file(), UPLOADER, "Bearer t"), "run-1");
  assertEquals(store.calls[0].args[0], {
    flowName: "dqd_plugin",
    name: `DQD_upload_${DATASET}`,
    tags: ["data_quality_dashboard", `dataset_id:${DATASET}`, "dqd_upload"],
    parameters: { options: { datasetId: DATASET, uploadedBy: "alex", uploadedById: "sub-1", fileName: "dqd_results.json" } },
    taskName: "upload_dqd_results",
    artifactKeySuffix: "dqd-output",
    artifactData: JSON.stringify(REPORT),
    artifactDescription: "Uploaded DQD output stored as JSON",
  });
});

Deno.test("upload stores nothing for a blocked file, a scanner outage, a bad file, a CDM data source or an unknown dataset", async () => {
  let dataset: () => Promise<unknown> = () => Promise.resolve(NO_CDM_DATASET);
  using _dataset = stub(PortalServerAPI.prototype, "getDataset", () => dataset());
  using store = stub(PrefectAPI.prototype, "createCompletedRunWithArtifact", () => Promise.resolve("run-1"));
  const scanned = (status: "infected" | "unavailable") =>
    new DqdUploadService(() =>
      Promise.resolve(status === "infected" ? { status, signature: "Eicar" } : { status, reason: "down" })
    );

  assertEquals(await codeOf(() => scanned("infected").upload(DATASET, file(), UPLOADER, "t")), "blocked");
  assertEquals(await codeOf(() => scanned("unavailable").upload(DATASET, file(), UPLOADER, "t")), "scan-unavailable");
  const clean = new DqdUploadService(() => Promise.resolve({ status: "not-scanned" }));
  assertEquals(await codeOf(() => clean.upload(DATASET, file("{}"), UPLOADER, "t")), "invalid");
  dataset = () => Promise.resolve({ id: DATASET, type: "webapi", schemaOption: "existing_cdm" });
  assertEquals(await codeOf(() => clean.upload(DATASET, file(), UPLOADER, "t")), "not-no-cdm");
  dataset = () => Promise.resolve(null);
  assertEquals(await codeOf(() => clean.upload(DATASET, file(), UPLOADER, "t")), "dataset-not-found");
  dataset = () => Promise.reject(Object.assign(new Error("Not Found"), { response: { status: 404 } }));
  assertEquals(await codeOf(() => clean.upload(DATASET, file(), UPLOADER, "t")), "dataset-not-found");
  dataset = () => Promise.reject(Object.assign(new Error("Bad gateway"), { response: { status: 502 } }));
  await assertRejects(() => clean.upload(DATASET, file(), UPLOADER, "t"), Error, "Bad gateway");
  assertEquals(store.calls.length, 0);
});

// Fakes the Prefect REST endpoints the upload uses; `failAt` makes that path answer 500.
function fakePrefect(failAt?: string) {
  // deno-lint-ignore no-explicit-any
  const calls: { method: string; path: string; body: any }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const path = String(input).replace("http://prefect.test", "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", path, body });
    if (path === failAt) return Promise.resolve(new Response("boom", { status: 500 }));
    const ids: Record<string, string> = { "/flows/": "flow-1", "/flow_runs/": "run-1", "/task_runs/": "task-1" };
    return Promise.resolve(Response.json({ id: ids[path] ?? "artifact-1" }));
  }) as typeof fetch;
  return { calls, [Symbol.dispose]: () => (globalThis.fetch = original) };
}

const RUN = {
  flowName: "dqd_plugin",
  name: "DQD_upload_x",
  tags: ["data_quality_dashboard"],
  parameters: { options: {} },
  taskName: "upload_dqd_results",
  artifactKeySuffix: "dqd-output",
  artifactData: "{}",
  artifactDescription: "d",
};

Deno.test("the stored run has a completed task that owns the artifact, like a real run", async () => {
  using prefect = fakePrefect();
  assertEquals(await new PrefectAPI("Bearer t").createCompletedRunWithArtifact(RUN), "run-1");

  assertEquals(prefect.calls.map((c) => c.path), ["/flows/", "/flow_runs/", "/task_runs/", "/artifacts/"]);
  const [, flowRun, taskRun, artifact] = prefect.calls.map((c) => c.body);
  assertEquals(flowRun.flow_id, "flow-1");
  assertEquals(flowRun.state.type, "COMPLETED");
  assertEquals([taskRun.flow_run_id, taskRun.state.type], ["run-1", "COMPLETED"]);
  assertEquals(artifact, {
    key: "run-1-dqd-output",
    type: "markdown",
    data: "{}",
    description: "d",
    flow_run_id: "run-1",
    task_run_id: "task-1",
  });
});

Deno.test("a failed task or artifact step deletes the run", async () => {
  for (const failAt of ["/task_runs/", "/artifacts/"]) {
    using prefect = fakePrefect(failAt);
    await assertRejects(() => new PrefectAPI("Bearer t").createCompletedRunWithArtifact(RUN));
    assertEquals(prefect.calls.at(-1), { method: "DELETE", path: "/flow_runs/run-1", body: undefined });
  }
});

// Runs the real route with a multipart body, as the portal sends it.
async function post(controller: DqdController, filename: string, content: string | Uint8Array, auth = true) {
  const body = Buffer.concat([
    Buffer.from(
      `--b\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/json\r\n\r\n`,
    ),
    Buffer.from(content),
    Buffer.from("\r\n--b--\r\n"),
  ]);
  const token = "Bearer " + ["e30", btoa(JSON.stringify({ sub: "sub-1" })), ""].join(".");
  const req = Object.assign(Readable.from([body]), {
    method: "POST",
    url: `/upload?datasetId=${DATASET}`,
    query: { datasetId: DATASET },
    username: "alex",
    headers: {
      ...(auth ? { authorization: token } : {}),
      "content-type": "multipart/form-data; boundary=b",
      "content-length": String(body.length),
    },
  });
  const handlers = findHandlerChain(controller.router, "post", "/upload");
  return await new Promise<[number, unknown]>((resolve, reject) => {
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

Deno.test("POST /upload answers 201 with the run id, or the error code and message", async () => {
  const uploads: unknown[][] = [];
  const service = {
    upload: (...args: unknown[]) => {
      uploads.push(args);
      return Promise.resolve("run-1");
    },
  } as unknown as DqdUploadService;
  const controller = new DqdController(service);

  assertEquals(await post(controller, "dqd_results.json", JSON.stringify(REPORT)), [201, { flowRunId: "run-1" }]);
  const [datasetId, received, uploader] = uploads[0] as [string, { originalname: string; buffer: Uint8Array }, unknown];
  assertEquals([datasetId, received.originalname, new TextDecoder().decode(received.buffer)], [
    DATASET,
    "dqd_results.json",
    JSON.stringify(REPORT),
  ]);
  assertEquals(uploader, UPLOADER);

  const [status, error] = await post(controller, "big.json", new Uint8Array(maxDqdUploadBytes + 1));
  assertEquals([status, (error as { code: string }).code], [413, "size"]);
  assertEquals((await post(controller, "x.json", "{}", false))[0], 401);

  const failing = new DqdController({
    upload: () => Promise.reject(new DqdUploadError("corrupt")),
  } as unknown as DqdUploadService);
  assertEquals(await post(failing, "dqd_results.json", "{"), [400, {
    code: "corrupt",
    message: "This file can't be opened. It may be damaged or in a different format.",
  }]);
});
