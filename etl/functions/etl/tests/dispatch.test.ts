import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { EtlRunService } from "../src/services/EtlRunService.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { WorkerUnavailableError } from "../src/api/WorkerUnavailableError.ts";

Deno.test("immediate ETL runs depend on queue readiness while schedules remain available", async () => {
  const original = globalThis.fetch;
  let ready = false;
  const sent = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/deployments/name/")) {
      return Response.json({ id: "deployment", work_pool_name: "pool", work_queue_name: "etl" });
    }
    if (url.endsWith("/work_pools/pool/queues/etl")) {
      return Response.json({ status: ready ? "READY" : "NOT_READY" });
    }
    assertEquals(url.endsWith("/deployments/deployment/create_flow_run"), true);
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "run" });
  };
  try {
    const service = new EtlRunService();
    const graph = { nodes: [], edges: [], variables: [], importLibs: [] };
    await assertRejects(() => service.testRun(graph, "token"), WorkerUnavailableError);
    assertEquals(sent.length, 0);
    const scheduled = new Date(Date.now() + 3600000).toISOString();
    await new PrefectAPI("token").createFlowRun("scheduled", "dataflow_ui_plugin", "dataflow_ui_plugin", {}, scheduled);
    assertEquals(sent[0].state.state_details.scheduled_time, scheduled);
    ready = true;
    assertEquals(await service.testRun(graph, "token"), "run");
    assertEquals(sent[1].parameters.options.test_mode, true);
  } finally {
    globalThis.fetch = original;
  }
});
