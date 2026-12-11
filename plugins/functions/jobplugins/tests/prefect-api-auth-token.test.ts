import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";

const FLOW_RUN_ID = "42706d5c-204d-4a27-b197-0a71234dde83";
const originalFetch = globalThis.fetch;

/** Replaces fetch with one that answers every call with `status`, counting calls. */
async function withFetchStatus(
  status: number,
  run: (calls: { count: number; urls: string[] }) => Promise<void>,
): Promise<void> {
  const calls = { count: 0, urls: [] as string[] };
  globalThis.fetch = (input: string | URL | Request) => {
    calls.count++;
    calls.urls.push(String(input));
    return Promise.resolve(new Response(null, { status }));
  };
  try {
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test("deleteInputAuthToken deletes the authtoken input of the flow run", async () => {
  await withFetchStatus(204, async (calls) => {
    const deleted = await new PrefectAPI("Bearer test-token").deleteInputAuthToken(FLOW_RUN_ID);

    assertEquals(deleted, true);
    assertEquals(calls.count, 1);
    assertEquals(calls.urls[0], `http://prefect.test/flow_runs/${FLOW_RUN_ID}/input/authtoken`);
  });
});

Deno.test("deleteInputAuthToken treats an input that is already gone as deleted, without retrying (#3815)", async () => {
  // Flows that read the token at the start delete the input themselves, so
  // jobplugins' fallback deletion finds it gone.
  await withFetchStatus(404, async (calls) => {
    const deleted = await new PrefectAPI("Bearer test-token").deleteInputAuthToken(FLOW_RUN_ID);

    assertEquals(deleted, true);
    assertEquals(calls.count, 1);
  });
});

Deno.test("deleteInputAuthToken still retries and fails on other errors", async () => {
  await withFetchStatus(500, async (calls) => {
    await assertRejects(
      () => new PrefectAPI("Bearer test-token").deleteInputAuthToken(FLOW_RUN_ID),
      Error,
      "HTTP error! status: 500",
    );
    assertEquals(calls.count, 3);
  });
});
