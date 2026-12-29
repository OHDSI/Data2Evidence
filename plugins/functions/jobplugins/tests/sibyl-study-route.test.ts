import "./_setup.ts";
import assert from "node:assert/strict";
import { checkSwitch } from "../ops/check-study-switch.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { candidateName, studyRoute } from "../src/api/StudyRoute.ts";

const dataset = "62466889-886d-47cf-9ced-122bf1bd785e";
const deploymentId = "f3c56eca-5af6-4df4-9b90-0413c2a00d55";
const sha256 = "1".repeat(64);
const route = `sibyl:${dataset}:${deploymentId}:${sha256}`;
const flow = "strategus_plugin";
const image = "ghcr.io/ohdsi/d2e-dataflow-gen-worker-studies-sibyl@sha256:" +
  "b".repeat(64);
const approved = {
  paused: true,
  id: deploymentId,
  work_queue_name: "studies",
  work_pool_name: "process-pool",
  schedules: [],
  job_variables: {
    command: "/app/run-flow.sh sibyl-hades-flow",
    env: { SIBYL_FLOW_SHA256: sha256 },
  },
};

Deno.test("only approved worker repositories pinned by digest can serve pilots", () => {
  const repo = "ghcr.io/ohdsi/sibyl-d2e-studies-worker";
  const digest = "a".repeat(64);
  const pinned = `${repo}@sha256:${digest}`;
  assert.deepEqual(studyRoute(route, dataset, flow, pinned), {
    deploymentId,
    sha256,
  });
  for (const ref of [
    repo,
    `${repo}:latest`,
    pinned.slice(0, -1),
    pinned + "0",
    pinned.replace("ohdsi", "other"),
    pinned.replace("ghcr.io", "example.com"),
    pinned.replace("worker@", "worker-test@"),
    pinned.replace("sha256", "sha512"),
  ]) {
    assert.throws(() => studyRoute(route, dataset, flow, ref), /pinned/);
  }
});

Deno.test("pilot, maintenance and rollback apply only to the canonical dataset", () => {
  assert.equal(studyRoute("canonical", dataset, flow), flow);
  assert.equal(studyRoute("legacy", dataset, flow), flow);
  assert.equal(studyRoute(route, deploymentId, flow), flow);
  assert.equal(studyRoute(`paused:${dataset}`, deploymentId, flow), flow);
  assert.throws(() => studyRoute(`paused:${dataset}`, dataset, flow), /paused/);
  assert.deepEqual(studyRoute(route, dataset.toUpperCase(), flow, image), {
    deploymentId,
    sha256,
  });
  assert.throws(() => studyRoute(route, dataset, flow, "latest"), /pinned/);
  for (
    const value of ["sibyl", route + ":extra", route.slice(0, -1), "paused:*"]
  ) {
    assert.throws(() => studyRoute(value, dataset, flow), /Invalid/);
  }
  assert.throws(() => studyRoute(route, "alias", flow), /unresolved/);
});

Deno.test("one on-demand dispatch, no retry, duplicate schedule or silent fallback", async () => {
  const original = globalThis.fetch;
  const api = new PrefectAPI("Bearer test");
  const params = {
    json_graph: { analysisSpecification: "{}" },
    options: { datasetId: "alias" },
  };
  const urls: string[] = [];
  let deployment: unknown = approved;
  let queue = 200;
  let response = 200;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/deployments/name/")) return Response.json(deployment);
    if (url.includes("/queues/")) {
      return Response.json({ status: "READY" }, { status: queue });
    }
    assert.deepEqual(JSON.parse(String(init?.body)).parameters, params);
    return Response.json({ id: "run" }, { status: response });
  };
  const submit = () =>
    api.createFlowRun(
      "study",
      studyRoute(route, dataset, flow, image),
      flow,
      params,
    );
  const writes = () =>
    urls.filter((url) => url.endsWith("/create_flow_run")).length;
  try {
    assert.equal(await submit(), "run");
    assert.deepEqual(urls.map((url) => new URL(url).pathname), [
      "/deployments/name/strategus_plugin/sibyl_strategus_plugin",
      "/work_pools/process-pool/queues/studies",
      `/deployments/${deploymentId}/create_flow_run`,
    ]);
    const job = approved.job_variables;
    for (
      const override of [
        { id: dataset },
        { paused: false },
        { work_queue_name: "default" },
        { work_pool_name: "" },
        { schedules: [{ active: true }] },
        { job_variables: { ...job, command: "old" } },
        { job_variables: { ...job, env: { SIBYL_FLOW_SHA256: "wrong" } } },
        { job_variables: { ...job, plugin_artifact: {} } },
      ]
    ) {
      deployment = { ...approved, ...override };
      await assert.rejects(submit(), /differs/);
    }
    await assert.rejects(
      api.createFlowRun("study", candidateName, flow, params),
      /routed/,
    );
    deployment = approved;
    queue = 503;
    await assert.rejects(submit(), /worker/);
    assert.equal(writes(), 1);
    queue = 200;
    response = 503;
    await assert.rejects(submit(), /executing flow/);
    assert.equal(writes(), 2);
    response = 200;
    deployment = {
      id: "old",
      work_queue_name: "studies",
      work_pool_name: "process-pool",
    };
    await api.createFlowRun(
      "study",
      studyRoute("legacy", dataset, flow),
      flow,
      params,
    );
    assert.ok(urls.at(-1)?.endsWith("/deployments/old/create_flow_run"));
    assert.equal(writes(), 3);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("site gate rejects a mixed, busy or unapproved worker inventory", () => {
  const worker = { name: "studies", image, installedSha256: sha256 };
  const inventory = {
    site: "pilot",
    approval: "review-42",
    datasetId: dataset,
    deployment: { ...approved, name: candidateName },
    previous: {
      id: "old",
      image: "previous-image",
      schedules: [],
      resultCount: 23,
    },
    workers: [worker],
    onlineStudiesWorkers: [worker.name],
    activeRunIds: [],
    queueStatus: "READY",
  };
  assert.equal(checkSwitch(inventory, "pilot", route, image).rollbackId, "old");
  for (
    const override of [
      { site: "other" },
      { approval: "" },
      { datasetId: deploymentId },
      { activeRunIds: ["prior"] },
      { queueStatus: "NOT_READY" },
      { previous: { ...inventory.previous, schedules: ["nightly"] } },
      { workers: [worker, worker] },
      { onlineStudiesWorkers: [worker.name, "old"] },
      { workers: [{ ...worker, installedSha256: "other" }] },
      { workers: [{ ...worker, image: "legacy" }] },
    ]
  ) {
    assert.throws(() =>
      checkSwitch({ ...inventory, ...override }, "pilot", route, image)
    );
  }
});
