import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("./bridge.js", import.meta.url), "utf8");

for (const provider of ["entra", undefined]) {
  test(`Atlas publishes the correct token after ${provider || "native"} login`, async () => {
    const token = "test." + btoa(JSON.stringify({ sub: "alice", idp_provider: provider })) + ".test";
    const store = new Map([["atlas_pkce_verifier", "v"], ["atlas_oidc_state", "ok"]]);
    const storage = {
      getItem: key => store.get(key), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key)
    };
    const steps = [];
    const expected = provider ? "renewed" : token;
    const config = { client_id: "client", authority_configuration: {
      issuer: "https://example.org/trex/oidc", authorization_endpoint: "/auth", token_endpoint: "/token"
    } };
    const location = { origin: "https://example.org", search: "?code=c&state=ok", replace: () => steps.push("redirect") };
    const fetch = async (url, options) => {
      if (url === "/token") {
        const params = new URLSearchParams(options.body);
        steps.push(params.get("grant_type"));
        if (params.get("grant_type") === "authorization_code") {
          return Response.json({ access_token: token, refresh_token: "original" });
        }
        assert.equal(params.get("refresh_token"), "original");
        assert.equal(params.get("resource"), config.authority_configuration.issuer);
        assert.equal(store.has("bearerToken"), false);
        return Response.json({ access_token: "renewed", refresh_token: "rotated" });
      }
      if (url.endsWith("/list")) {
        steps.push("sync");
        return Response.json({});
      }
      steps.push(options.headers.Authorization);
      return Response.json({ username: "alice" });
    };
    runInNewContext(source, {
      location, window: { ENV_DATA: { REACT_APP_IDP_OIDC_CONFIG: JSON.stringify(config) } },
      localStorage: storage, sessionStorage: storage, fetch, atob, URL, URLSearchParams,
      setTimeout, clearTimeout, AbortSignal, AbortController, console, document: { getElementById: () => null }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(steps, ["authorization_code", "sync", ...(provider ? ["refresh_token"] : []), "Bearer " + expected, "redirect"]);
    assert.equal(store.get("bearerToken"), expected);
    assert.equal(store.get("atlas_refresh_token"), provider ? "rotated" : "original");
  });
}
