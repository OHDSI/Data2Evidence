import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { CachedbService } from "../src/services/CachedbService.ts";

type PrefectCall = { url: string; body: Record<string, unknown> | undefined };

async function withPrefect<T>(
  filterResponse: () => Response,
  run: (service: CachedbService) => Promise<T>,
): Promise<{ calls: PrefectCall[]; result: T }> {
  const calls: PrefectCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/flow_runs/filter")) return Promise.resolve(filterResponse());
    return Promise.resolve(Response.json({ id: "run-1", work_queue_name: "default" }));
  }) as typeof fetch;
  try {
    return { result: await run(new CachedbService()), calls };
  } finally {
    globalThis.fetch = original;
  }
}

async function createdRun(previousFlowRunId?: string | null) {
  const { calls } = await withPrefect(
    () => Response.json([]),
    (service) =>
      // deno-lint-ignore no-explicit-any
      service.createCachedbFileFlowRun({ cacheId: "_ds" } as any, "token", previousFlowRunId),
  );
  return calls.find((c) => c.url.endsWith("/create_flow_run"))!.body!;
}

Deno.test("a cache run is tagged with its cache id", async () => {
  const body = await createdRun();
  assertEquals(body.tags, ["cache:_ds"]);
  assertEquals("idempotency_key" in body, false);
});

Deno.test("callers that saw the same previous run share an idempotency key", async () => {
  assertEquals((await createdRun(null)).idempotency_key, "cache:_ds:first");
  assertEquals((await createdRun("run-0")).idempotency_key, "cache:_ds:run-0");
});

Deno.test("the latest run is looked up by tag", async () => {
  const { calls, result } = await withPrefect(
    () => Response.json([{ id: "run-9", state: { type: "RUNNING" } }]),
    (service) => service.getLatestFlowRun("_ds", "token"),
  );
  assertEquals(result.id, "run-9");
  assertEquals(calls.length, 1);
  assertEquals(calls[0].body, {
    sort: "START_TIME_DESC",
    limit: 1,
    flow_runs: { tags: { all_: ["cache:_ds"] } },
  });
});

Deno.test("no run is null and a failed lookup is an error", async () => {
  const lookup = (service: CachedbService) => service.getLatestFlowRun("_ds", "token");
  assertEquals((await withPrefect(() => Response.json([]), lookup)).result, null);
  await assertRejects(() => withPrefect(() => new Response("", { status: 500 }), lookup));
});

Deno.test("an older active cache build takes precedence over a newer completed build", async () => {
  const completed = { id: "new", state: { name: "Completed" } };
  const running = { id: "old", state: { type: "RUNNING" } };
  const responses = [[completed], [running]];
  const { calls, result } = await withPrefect(
    () => Response.json(responses.shift()),
    (service) => service.getLatestFlowRun("_ds", "token"),
  );
  assertEquals(result, running);
  assertEquals(calls[1].body, {
    sort: "START_TIME_DESC",
    limit: 1,
    flow_runs: {
      tags: { all_: ["cache:_ds"] },
      state: { type: { not_any_: ["COMPLETED", "FAILED", "CRASHED", "CANCELLED"] } },
    },
  });
});

Deno.test("only return the latest terminal build after ruling out active builds", async () => {
  for (const type of ["COMPLETED", "FAILED", "CRASHED", "CANCELLED"]) {
    const latest = { id: "new", state: { type } };
    const responses = [[latest], []];
    const { calls, result } = await withPrefect(
      () => Response.json(responses.shift()),
      (service) => service.getLatestFlowRun("_ds", "token"),
    );
    assertEquals(calls.length, 2);
    assertEquals(result, latest);
  }
});

Deno.test("a failed active-run check cannot fall back to a completed build", async () => {
  let first = true;
  await assertRejects(() => withPrefect(
    () => {
      if (!first) return new Response("", { status: 503 });
      first = false;
      return Response.json([{ id: "new", state: { type: "COMPLETED" } }]);
    },
    (service) => service.getLatestFlowRun("_ds", "token"),
  ));
});
