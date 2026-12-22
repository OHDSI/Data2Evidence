import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { WorkerUnavailableError } from "../src/api/WorkerUnavailableError.ts";

/**
 * Fakes Prefect's API for one createFlowRun: the deployment lookup returns
 * `queue`, the work queue lookup returns `queueStatus` (or fails when it is a
 * number), and create_flow_run succeeds. Returns the URLs that were fetched.
 */
async function createRun(
  queue: string,
  queueStatus: string | number,
): Promise<{ urls: string[]; result: Promise<string> }> {
  const urls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/deployments/name/")) {
      return Promise.resolve(Response.json({
        id: "dep-1",
        infrastructure_document_id: null,
        work_pool_name: "process-pool",
        work_queue_name: queue,
      }));
    }
    if (url.includes("/work_pools/")) {
      return Promise.resolve(
        typeof queueStatus === "number"
          ? new Response("", { status: queueStatus })
          : Response.json({ name: queue, status: queueStatus }),
      );
    }
    return Promise.resolve(Response.json({ id: "run-1" }));
  }) as typeof fetch;
  const result = new PrefectAPI("token")
    .createFlowRun("run", "strategus_plugin", "strategus_plugin", {});
  try {
    await result.catch(() => {});
  } finally {
    globalThis.fetch = original;
  }
  return { urls, result };
}

Deno.test("a run on the default queue does not look up the queue", async () => {
  const { urls, result } = await createRun("default", "NOT_READY");
  assertEquals(await result, "run-1");
  assertEquals(urls.some((u) => u.includes("/work_pools/")), false);
});

Deno.test("a run on a queue a worker polls is created", async () => {
  const { urls, result } = await createRun("studies", "READY");
  assertEquals(await result, "run-1");
  assertEquals(
    urls.some((u) => u.endsWith("/work_pools/process-pool/queues/studies")),
    true,
  );
});

Deno.test("a run on a queue no worker polls is refused", async () => {
  const { urls, result } = await createRun("etl", "NOT_READY");
  const error = await assertRejects(() => result, WorkerUnavailableError);
  assertEquals(error.workQueue, "etl");
  assertEquals(urls.some((u) => u.includes("/create_flow_run")), false);
});

Deno.test("a failed queue lookup does not block the run", async () => {
  const { result } = await createRun("studies", 500);
  assertEquals(await result, "run-1");
});
