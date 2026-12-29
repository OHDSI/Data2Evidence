import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("token-keeper.js", import.meta.url), "utf8");

const jwt = (exp) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

function browser() {
  const store = new Map([
    ["bearerToken", jwt(Math.floor(Date.now() / 1000) + 60)],
    ["atlas_refresh_token", "rt-0"],
    ["atlas_oidc_cfg", JSON.stringify({ tokenEndpoint: "/token", clientId: "atlas" })],
  ]);
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  let held = Promise.resolve();
  const locks = {
    request(_name, fn) {
      const run = held.then(() => fn());
      held = run.catch(() => {});
      return run;
    },
  };
  const server = { valid: "rt-0", grants: 0, refused: 0 };
  async function fetch(_url, { body }) {
    await new Promise((r) => setTimeout(r, 5));
    const rt = new URLSearchParams(body).get("refresh_token");
    if (rt !== server.valid) {
      server.refused++;
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    server.grants++;
    server.valid = `rt-${server.grants}`;
    return Response.json({ access_token: jwt(Math.floor(Date.now() / 1000) + 600), refresh_token: server.valid });
  }
  return { store, localStorage, locks, server, fetch };
}

function openTab(b, { withLocks = true } = {}) {
  const window = { dispatchEvent() {}, navigator: withLocks ? { locks: b.locks } : {} };
  vm.runInNewContext(source, {
    window, localStorage: b.localStorage, fetch: b.fetch, URLSearchParams, StorageEvent: class {}, atob,
    setInterval: () => 0, Date, JSON, Math,
  });
  return window.__atlasTokenKeeper;
}

test("two tabs refreshing together send the refresh token once", async () => {
  const b = browser();
  const tabs = [openTab(b), openTab(b)];
  const tokens = await Promise.all(tabs.map((t) => t.refresh()));
  assert.equal(b.server.grants, 1);
  assert.equal(b.server.refused, 0);
  assert.equal(b.store.get("atlas_refresh_token"), "rt-1");
  assert.equal(tokens[0], tokens[1]);
});

test("without the lock a second tab replays the rotated token", async () => {
  const b = browser();
  await Promise.all([openTab(b, { withLocks: false }), openTab(b, { withLocks: false })].map((t) => t.refresh()));
  assert.equal(b.server.refused, 1);
});

test("a later refresh in the other tab uses the rotated token", async () => {
  const b = browser();
  const [first, second] = [openTab(b), openTab(b)];
  await first.refresh();
  await second.refresh();
  assert.equal(b.server.refused, 0);
  assert.equal(b.store.get("atlas_refresh_token"), b.server.valid);
});
