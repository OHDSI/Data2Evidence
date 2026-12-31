import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("token-keeper.js", import.meta.url), "utf8");

const jwt = (exp) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

// `lag` is how long one tab's localStorage writes take to reach the other tabs.
function browser({ lag = 0 } = {}) {
  const initial = [
    ["bearerToken", jwt(Math.floor(Date.now() / 1000) + 60)],
    ["atlas_refresh_token", "rt-0"],
    ["atlas_oidc_cfg", JSON.stringify({ tokenEndpoint: "/token", clientId: "atlas" })],
  ];
  const tabs = [];
  function propagate(from, key, value) {
    for (const tab of tabs) {
      if (tab === from) continue;
      const apply = () => {
        value === null ? tab.store.delete(key) : tab.store.set(key, value);
        for (const fn of tab.listeners) fn({ key });
      };
      lag ? setTimeout(apply, lag) : apply();
    }
  }
  function storage() {
    const tab = { store: new Map(initial), listeners: new Set() };
    tabs.push(tab);
    tab.localStorage = {
      getItem: (k) => (tab.store.has(k) ? tab.store.get(k) : null),
      setItem: (k, v) => { tab.store.set(k, String(v)); propagate(tab, k, String(v)); },
      removeItem: (k) => { tab.store.delete(k); propagate(tab, k, null); },
    };
    return tab;
  }
  let held = false;
  const queue = [];
  const locks = {
    request(_name, opts, fn) {
      if (typeof opts === "function") [fn, opts] = [opts, {}];
      if (held && opts.ifAvailable) return Promise.resolve(fn(null));
      return new Promise((grant) => {
        queue.push(grant);
        if (!held) next();
      }).then(() => Promise.resolve(fn({})).finally(() => { held = false; next(); }));
    },
  };
  function next() {
    const grant = queue.shift();
    if (grant) { held = true; grant(); }
  }
  const server = { valid: "rt-0", grants: 0, refused: 0, status: 0 };
  async function fetch(_url, { body }) {
    await new Promise((r) => setTimeout(r, 5));
    if (server.status) return Response.json({}, { status: server.status });
    const rt = new URLSearchParams(body).get("refresh_token");
    if (rt !== server.valid) {
      server.refused++;
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    server.grants++;
    server.valid = `rt-${server.grants}`;
    return Response.json({ access_token: jwt(Math.floor(Date.now() / 1000) + 600), refresh_token: server.valid });
  }
  return { storage, tabs, locks, server, fetch };
}

function openTab(b, { withLocks = true } = {}) {
  const tab = b.storage();
  const events = [];
  const window = {
    dispatchEvent: (e) => events.push(e.type),
    addEventListener: (_t, fn) => tab.listeners.add(fn),
    removeEventListener: (_t, fn) => tab.listeners.delete(fn),
    navigator: withLocks ? { locks: b.locks } : {},
  };
  vm.runInNewContext(source, {
    window, localStorage: tab.localStorage, fetch: b.fetch, URLSearchParams, StorageEvent: class {}, CustomEvent: class { constructor(type) { this.type = type; } }, atob,
    setInterval: () => 0, setTimeout, clearTimeout, Date, JSON, Math, Promise,
  });
  return { keeper: window.__atlasTokenKeeper, tab, events };
}

const stored = (tab, k) => tab.localStorage.getItem(k);

test("two tabs refreshing together send the refresh token once", async () => {
  const b = browser();
  const tabs = [openTab(b), openTab(b)];
  const tokens = await Promise.all(tabs.map((t) => t.keeper.refresh()));
  assert.equal(b.server.grants, 1);
  assert.equal(b.server.refused, 0);
  assert.equal(stored(tabs[0].tab, "atlas_refresh_token"), "rt-1");
  assert.equal(tokens[0], tokens[1]);
});

test("without the lock a second tab replays the rotated token", async () => {
  const b = browser();
  await Promise.all([openTab(b, { withLocks: false }), openTab(b, { withLocks: false })].map((t) => t.keeper.refresh()));
  assert.equal(b.server.refused, 1);
});

test("a later refresh in the other tab uses the rotated token", async () => {
  const b = browser();
  const [first, second] = [openTab(b), openTab(b)];
  await first.keeper.refresh();
  await second.keeper.refresh();
  assert.equal(b.server.refused, 0);
  assert.equal(stored(second.tab, "atlas_refresh_token"), b.server.valid);
});

test("a tab that sees the other tab's write late still does not send the old token", async () => {
  const b = browser({ lag: 30 });
  const tabs = [openTab(b), openTab(b)];
  const tokens = await Promise.all(tabs.map((t) => t.keeper.refresh()));
  assert.equal(b.server.grants, 1);
  assert.equal(b.server.refused, 0);
  assert.equal(tokens[0], tokens[1]);
  for (const t of tabs) assert.equal(stored(t.tab, "atlas_refresh_token"), "rt-1");
});

test("a refused refresh drops the token and tells every tab the session ended", async () => {
  const b = browser();
  const [first, second] = [openTab(b), openTab(b)];
  b.server.status = 400;
  assert.equal(await first.keeper.refresh(), null);
  assert.deepEqual(first.events, ["d2e:session-ended"]);
  for (const t of [first, second]) {
    assert.equal(stored(t.tab, "atlas_refresh_token"), null);
    assert.ok(stored(t.tab, "d2e.session.ended"));
  }
});

test("a server error keeps the refresh token for the next try", async () => {
  const b = browser();
  const tab = openTab(b);
  b.server.status = 502;
  assert.equal(await tab.keeper.refresh(), null);
  assert.equal(stored(tab.tab, "atlas_refresh_token"), "rt-0");
  assert.equal(stored(tab.tab, "d2e.session.ended"), null);
  assert.deepEqual(tab.events, []);
  b.server.status = 0;
  assert.ok(await tab.keeper.refresh());
  assert.equal(b.server.grants, 1);
});
