import "./_setup.ts";
import express from "express";
import { services } from "../src/env.ts";
import { assertEquals } from "@std/assert";
import { etlPath, legacyEtl } from "../src/legacyEtl.ts";

Deno.test("legacy editor preserves uploads and query strings", () => {
  assertEquals(etlPath("POST", "/jobplugins/dataflow/node/file?nodeId=a%2Fb"), "/etl-api/dataflow/node/file?nodeId=a%2Fb");
  assertEquals(etlPath("POST", "/jobplugins/prefect/flow-run/00000000-0000-4000-a000-000000000001"), "/etl-api/runs/00000000-0000-4000-a000-000000000001");
  for (const name of ["white-rabbit", "perseus", "concept-mapping-suggestions"]) {
    assertEquals(etlPath("GET", "/jobplugins/" + name), "/etl-api/" + name);
  }
});

Deno.test("generic job control, DQD and notebooks stay in Jobplugins", () => {
  for (const path of ["dataflow-other", "researcher/dqd/flow-run", "prefect/jupyter-kernel/flow-run/strategus",
    "prefect/flow-run/id/cancellation", "prefect/flow-run/id/input-auth-token", "prefect/flow-run/id/state"]) {
    assertEquals(etlPath("POST", "/jobplugins/" + path), undefined);
  }
});

Deno.test("legacy proxy forwards multipart bytes, bearer token and upstream status", async () => {
  const previous = services.jobplugins;
  const bytes = new Uint8Array([0, 255, 13, 10, 45, 45]);
  let received;
  const target = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, async request => {
    received = {
      url: new URL(request.url).pathname + new URL(request.url).search,
      authorization: request.headers.get("authorization"),
      body: new Uint8Array(await request.arrayBuffer()),
    };
    return new Response("busy", { status: 503 });
  });
  services.jobplugins = "http://127.0.0.1:" + target.addr.port;
  const app = express();
  app.use(legacyEtl);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise(resolve => server.once("listening", resolve));
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/jobplugins/dataflow/node/file?nodeId=n", {
      method: "POST",
      body: bytes,
      headers: { authorization: "Bearer test", "content-type": "multipart/form-data; boundary=test" },
    });
    assertEquals(response.status, 503);
    assertEquals(await response.text(), "busy");
    assertEquals(received, { url: "/etl-api/dataflow/node/file?nodeId=n", authorization: "Bearer test", body: bytes });
  } finally {
    services.jobplugins = previous;
    await new Promise(resolve => server.close(resolve));
    await target.shutdown();
  }
});
