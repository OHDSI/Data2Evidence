/*
 * Atlas3 token keeper (injected into index.html): silently refreshes the Logto
 * bearerToken (stored by /atlas-login/) with the stored refresh token before it
 * expires (~1h), so the session stays alive and the login dialog doesn't reappear.
 */
(function () {
  "use strict";

  var TOKEN_KEY = "bearerToken";
  var RT_KEY = "atlas_refresh_token";
  var CFG_KEY = "atlas_oidc_cfg";
  var CHECK_MS = 60000;        // check once a minute
  var REFRESH_BEFORE_S = 420;  // refresh when <7 min remain, ahead of Atlas3's 5-min expiry warning

  function decodeExp(jwt) {
    try {
      var payload = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(payload)).exp || 0;
    } catch (e) {
      return 0;
    }
  }

  // Single-flight: Logto rotates refresh tokens, so collapse concurrent callers
  // (expiry timer + stale-token guard) onto one grant to avoid a revoked-token logout.
  var inFlight = null;
  function refresh() {
    if (!inFlight) {
      var seen = { rt: localStorage.getItem(RT_KEY), token: localStorage.getItem(TOKEN_KEY) };
      inFlight = acrossTabs(function (waited) {
        return (waited ? rotatedElsewhere(seen) : Promise.resolve(false)).then(function (rotated) {
          // Another tab refreshed while this one waited.
          if (rotated) return localStorage.getItem(TOKEN_KEY);
          return doRefresh();
        });
      }).finally(function () { inFlight = null; });
    }
    return inFlight;
  }

  // Tabs share the refresh token, and background tabs wake on the same tick; a second
  // tab sending the token just rotated signs the user out on every device.
  var LOCK = "d2e-atlas-token-refresh";
  function acrossTabs(fn) {
    var locks = window.navigator && window.navigator.locks;
    if (!locks) return fn(false);
    return locks.request(LOCK, { ifAvailable: true }, function (lock) {
      return lock ? fn(false) : locks.request(LOCK, function () { return fn(true); });
    });
  }

  // Another tab's localStorage writes can reach this tab after its lock is released.
  var PROPAGATE_MS = 1000;
  function rotatedElsewhere(seen) {
    // A failed refresh in the other tab only removes the refresh token.
    function settled() {
      var rt = localStorage.getItem(RT_KEY);
      if (rt === seen.rt) return false;
      return rt === null || localStorage.getItem(TOKEN_KEY) !== seen.token;
    }
    return new Promise(function (resolve) {
      if (settled()) return resolve(true);
      var timer = setTimeout(done, PROPAGATE_MS);
      function onStorage() { if (settled()) done(); }
      function done() {
        window.removeEventListener("storage", onStorage);
        clearTimeout(timer);
        resolve(localStorage.getItem(RT_KEY) !== seen.rt);
      }
      window.addEventListener("storage", onStorage);
    });
  }

  // idle-guard.js asks the user to sign in again: this tab through the event, the others through storage.
  var ENDED_KEY = "d2e.session.ended";
  function sessionEnded() {
    localStorage.setItem(ENDED_KEY, String(Date.now()));
    try { window.dispatchEvent(new CustomEvent("d2e:session-ended")); } catch (e) { /* ignore */ }
  }

  // Returns the new access token, or null if there's nothing to refresh with / it failed.
  async function doRefresh() {
    var rt = localStorage.getItem(RT_KEY);
    var cfgRaw = localStorage.getItem(CFG_KEY);
    if (!rt || !cfgRaw) return null;
    var cfg;
    try { cfg = JSON.parse(cfgRaw); } catch (e) { return null; }
    if (!cfg.tokenEndpoint || !cfg.clientId) return null;

    try {
      var body = new URLSearchParams();
      body.set("grant_type", "refresh_token");
      body.set("refresh_token", rt);
      body.set("client_id", cfg.clientId);
      if (cfg.resource) body.set("resource", cfg.resource);
      // Omit scope: re-requesting offline_access on refresh is rejected by Logto
      // ("refresh token missing requested scope"); reuse the original grant.

      var resp = await fetch(cfg.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      // A logout or another user's sign-in replaced the session meanwhile; this answer belongs to the old one.
      if (localStorage.getItem(RT_KEY) !== rt) return null;
      if (!resp.ok) {
        // Refused: the session has ended (max lifetime, logout elsewhere). Anything else may pass, so retry next tick.
        if (resp.status === 400 || resp.status === 401) {
          localStorage.removeItem(RT_KEY);
          sessionEnded();
        }
        return null;
      }
      var data = await resp.json();
      if (localStorage.getItem(RT_KEY) !== rt) return null;
      if (data.refresh_token) localStorage.setItem(RT_KEY, data.refresh_token); // rotating RTs
      if (data.id_token) localStorage.setItem("atlas_id_token", data.id_token);
      if (data.access_token) {
        localStorage.setItem(TOKEN_KEY, data.access_token);
        // Same-tab writes don't fire a 'storage' event, so dispatch one so Atlas3's
        // cross-tab sync adopts the refreshed token (in-memory + cookie) in this tab.
        try {
          window.dispatchEvent(new StorageEvent("storage", {
            key: TOKEN_KEY,
            newValue: data.access_token,
            storageArea: localStorage,
          }));
        } catch (e) { /* StorageEvent ctor unsupported — reload will pick it up */ }
        return data.access_token;
      }
      return null;
    } catch (e) {
      /* network error — try again next tick */
      return null;
    }
  }

  // Exposed so the stale-token guard can force a refresh on demand.
  window.__atlasTokenKeeper = { refresh: refresh };

  function tick() {
    var token = localStorage.getItem(TOKEN_KEY);
    if (!token) return; // not logged in — nothing to keep alive
    var exp = decodeExp(token);
    var now = Math.floor(Date.now() / 1000);
    if (!exp || exp - now < REFRESH_BEFORE_S) {
      void refresh();
    }
  }

  tick();
  setInterval(tick, CHECK_MS);
})();
