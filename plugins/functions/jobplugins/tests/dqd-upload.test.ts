import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { DqdService } from "../src/services/DqdService.ts";
import { DqdUploadError, DqdUploadService, parseDqdResult } from "../src/services/DqdUploadService.ts";

const DATASET = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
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

// An in-memory Prefect: stores what the upload creates and answers the filters the DQ reads use.
// `failAt` makes that request ("METHOD /path", ids as ":id") answer 500.
function fakePrefect(failAt?: string) {
  // deno-lint-ignore no-explicit-any
  const runs = new Map<string, any>();
  // deno-lint-ignore no-explicit-any
  const artifacts: any[] = [];
  // For each request made while a run carries tags: does every such run have its artifact?
  const visibleRunsComplete: boolean[] = [];
  let next = 0;
  const original = globalThis.fetch;
  const answer = (input: string | URL | Request, init?: RequestInit): Response => {
    const path = String(input).replace("http://prefect.test", "");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (`${init?.method} ${path.replace(/id-\d+/, ":id")}` === failAt) return new Response("boom", { status: 500 });
    const id = `id-${++next}`;
    switch (`${init?.method} ${path}`) {
      case "POST /flows/":
      case "POST /task_runs/":
        return Response.json({ id });
      case "POST /flow_runs/": {
        // Like Prefect: a key that is already used returns its run unchanged.
        const same = [...runs.values()].find((run) => run.idempotency_key && run.idempotency_key === body.idempotency_key);
        const run = same ?? { tags: [], ...body, id, state_type: body.state.type, start_time: new Date().toISOString() };
        runs.set(run.id, run);
        return Response.json(run);
      }
      case "POST /artifacts/":
        artifacts.push(body);
        return Response.json({ id });
      case "POST /flow_runs/filter": {
        const { id: ids, tags, name } = body.flow_runs;
        return Response.json([...runs.values()].filter((run) =>
          (!ids || ids.any_.includes(run.id)) &&
          (!tags || tags.all_.every((tag: string) => run.tags.includes(tag))) &&
          (!name || name.any_.includes(run.name))
        ));
      }
      case "POST /artifacts/filter": {
        const ids = body.artifacts?.flow_run_id?.any_ ?? body.flow_runs?.id?.any_;
        return Response.json(artifacts.filter((artifact) => ids.includes(artifact.flow_run_id)));
      }
    }
    const [, kind, target, action] = path.split("/");
    if (init?.method === "POST" && action === "set_state") {
      runs.get(target).state_type = body.state.type;
      return Response.json({ status: "ACCEPT" });
    }
    if (init?.method === "PATCH" && kind === "flow_runs") {
      Object.assign(runs.get(target), body);
      return new Response(null, { status: 204 });
    }
    if (init?.method === "DELETE" && kind === "flow_runs") {
      runs.delete(target);
      return new Response(null, { status: 204 });
    }
    return new Response(`unexpected ${init?.method} ${path}`, { status: 500 });
  };
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const response = answer(input, init);
    for (const run of runs.values()) {
      if (run.tags.length) visibleRunsComplete.push(artifacts.some((artifact) => artifact.flow_run_id === run.id));
    }
    return Promise.resolve(response);
  }) as typeof fetch;
  return { runs, artifacts, visibleRunsComplete, [Symbol.dispose]: () => (globalThis.fetch = original) };
}

const dataset = (schemaOption: string) => ({ id: DATASET, schemaOption, databaseCode: "db", schemaName: "cdm" });
const clean = () => new DqdUploadService(() => Promise.resolve({ status: "clean" }));

Deno.test("an uploaded result reads back through the DQ endpoints like a real run", async () => {
  using _portal = stub(PortalServerAPI.prototype, "getDataset", () => Promise.resolve(dataset("no_cdm")));
  using _prefect = fakePrefect();
  const token = "Bearer t";

  const runId = await clean().upload(DATASET, file(), UPLOADER, token);

  const dqd = new DqdService();
  const latest = await dqd.getLatestFlowRunWithoutCohort(DATASET, token);
  assertEquals(latest.id, runId);
  assertEquals(latest.parameters.options.uploadedBy, "alex");
  assertEquals(await dqd.getDataQualityResult(runId, token), REPORT.CheckResults);
  assertEquals((await dqd.getDataQualityOverview(runId, token))?.dqdVersion, "2.6.0");
  // History only reads artifacts owned by a task run.
  assertEquals(await dqd.getDataQualityHistory(DATASET, token), [{ cdmReleaseDate: "2019-05-25", failed: 1 }]);
});

Deno.test("an upload can't be found before its result is stored", async () => {
  using _portal = stub(PortalServerAPI.prototype, "getDataset", () => Promise.resolve(dataset("no_cdm")));
  using prefect = fakePrefect();

  await clean().upload(DATASET, file(), UPLOADER, "t");

  // Atlas stops polling at a completed run, so it must never find one without a result.
  assertEquals(prefect.visibleRunsComplete.length > 0, true);
  assertEquals(prefect.visibleRunsComplete.every(Boolean), true);
});

Deno.test("a refused or failed upload leaves no run", async () => {
  let current = dataset("no_cdm");
  using _portal = stub(PortalServerAPI.prototype, "getDataset", () =>
    current ? Promise.resolve(current) : Promise.reject(Object.assign(new Error("Not Found"), { response: { status: 404 } })));
  const scanned = (status: "infected" | "unavailable") =>
    new DqdUploadService(() => Promise.resolve(status === "infected" ? { status, signature: "Eicar" } : { status, reason: "down" }));

  const cases: [string, () => Promise<unknown>, string?][] = [
    ["not-no-cdm", () => { current = dataset("existing_cdm"); return clean().upload(DATASET, file(), UPLOADER, "t"); }],
    ["dataset-not-found", () => { current = null as never; return clean().upload(DATASET, file(), UPLOADER, "t"); }],
    ["type", () => clean().upload(DATASET, file("{}", "dqd_results.pdf"), UPLOADER, "t")],
    ["corrupt", () => clean().upload(DATASET, file("{"), UPLOADER, "t")],
    ["invalid", () => clean().upload(DATASET, file("{}"), UPLOADER, "t")],
    ["blocked", () => scanned("infected").upload(DATASET, file(), UPLOADER, "t")],
    ["scan-unavailable", () => scanned("unavailable").upload(DATASET, file(), UPLOADER, "t")],
    ["artifact error", () => clean().upload(DATASET, file(), UPLOADER, "t"), "POST /artifacts/"],
    ["tag error", () => clean().upload(DATASET, file(), UPLOADER, "t"), "PATCH /flow_runs/:id"],
  ];
  for (const [expected, upload, failAt] of cases) {
    if (expected !== "not-no-cdm" && expected !== "dataset-not-found") current = dataset("no_cdm");
    using prefect = fakePrefect(failAt);
    const code = await codeOf(upload);
    if (failAt) assertEquals(code.startsWith("not a DqdUploadError"), true, expected);
    else assertEquals(code, expected);
    assertEquals(prefect.runs.size, 0, expected);
  }
});

Deno.test("cancelling an upload works at every stage", async () => {
  using _portal = stub(PortalServerAPI.prototype, "getDataset", () => Promise.resolve(dataset("no_cdm")));
  const ID = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
  const cancel = () => clean().cancel(DATASET, ID, UPLOADER, "t");
  const states = (prefect: { runs: Map<string, { state_type: string }> }) =>
    [...prefect.runs.values()].map((run) => run.state_type);

  // While the file is checked: the check finishes, but nothing is stored.
  {
    using prefect = fakePrefect();
    const cancelledDuringScan = new DqdUploadService(async () => {
      await cancel();
      return { status: "clean" };
    });
    await cancelledDuringScan.upload(DATASET, file(), UPLOADER, "t", ID);
    assertEquals([states(prefect), prefect.artifacts.length], [["CANCELLED"], 0]);
  }
  // While it is stored: the save goes on, but its run stays cancelled.
  {
    using prefect = fakePrefect();
    const send = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      if (input.endsWith("/artifacts/")) await cancel();
      return await send(input, init);
    }) as typeof fetch;
    await clean().upload(DATASET, file(), UPLOADER, "t", ID);
    assertEquals(states(prefect), ["CANCELLED"]);
  }
  // After it was stored: its run is cancelled, and the earlier result is the latest again.
  {
    using prefect = fakePrefect();
    const earlier = await clean().upload(DATASET, file(), UPLOADER, "t");
    await clean().upload(DATASET, file(), UPLOADER, "t", ID);
    await cancel();
    assertEquals(states(prefect), ["COMPLETED", "CANCELLED"]);
    const shown = [...prefect.runs.values()].filter((run) => run.state_type !== "CANCELLED" && run.tags.length);
    assertEquals(shown.map((run) => run.id), [earlier]);
  }
});

Deno.test("sending the same upload again stores it once", async () => {
  using _portal = stub(PortalServerAPI.prototype, "getDataset", () => Promise.resolve(dataset("no_cdm")));
  using prefect = fakePrefect();
  const ID = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

  const first = await clean().upload(DATASET, file(), UPLOADER, "t", ID);
  assertEquals(await clean().upload(DATASET, file(), UPLOADER, "t", ID), first);
  assertEquals([prefect.runs.size, prefect.artifacts.length], [1, 1]);
});
