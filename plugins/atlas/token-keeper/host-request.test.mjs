import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function host(enabled = true) {
  let token = "first";
  const calls = [];
  const window = {
    addEventListener() {},
    async fetch(path, options) {
      calls.push({ path, ...options });
      if (path.endsWith("/capabilities")) return Response.json({ browserSession: enabled });
      if (path.endsWith("/session")) return Response.json({ handle: token + "-handle", expires: Date.now() + 60000 });
      return new Response(null, { status: 403 });
    },
  };
  vm.runInNewContext(readFileSync(new URL("host-request.js", import.meta.url), "utf8"), {
    window, localStorage: { getItem: () => token },
  });
  return { window, calls, change: () => { token = "second"; } };
}

test("one session for concurrent requests, no bearer on reads or alternate credential after denial", async () => {
  const { window, calls, change } = host();
  const request = window.ohdsiRequest;
  const results = await Promise.all([request("cohorts"), request("graphql", { query: "{ viewer }" })]);
  assert.deepEqual(results.map((r) => r.status), [403, 403]);
  assert.equal(calls.length, 4);
  assert.equal(calls[1].headers.Authorization, "Bearer first");
  for (const call of calls.slice(2)) {
    assert.equal(call.headers.Authorization, undefined);
    assert.equal(call.headers["x-d2e-session"], "first-handle");
    assert.equal(call.redirect, "error");
  }
  change();
  await request("cohort", { id: 7 });
  assert.equal(calls.at(-1).path, "/WebAPI/cohortdefinition/7");
  assert.equal(calls.at(-1).headers["x-d2e-session"], "second-handle");
  await window.ohdsiSignOut();
  assert.equal(calls.at(-1).method, "DELETE");
  await assert.rejects(request("cohorts"), /No host session/);
});

test("old mode is explicit and callers cannot supply paths", async () => {
  const { window, calls } = host(false);
  await assert.rejects(window.ohdsiRequest("cohort", { id: "../admin" }));
  await assert.rejects(window.ohdsiRequest("/admin"));
  assert.equal(calls.length, 0);
  assert.equal(await window.ohdsiRequest("cohorts"), undefined);
  assert.equal(calls.length, 1);
});
