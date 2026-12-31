/*
 * Atlas3 login guard (injected into index.html, runs before Atlas3 boots).
 * If there's no usable token — or we've landed on Atlas3's broken WebAPI
 * "/#/welcome&token=<HS256>" fallback (which trex rejects) — redirect through the
 * Logto bridge (/atlas-login/) for silent SSO. Also enforces the admin feature
 * flags: hides the Pythia FAB when "pythia" is off, and drops flag-gated plugins
 * from the Atlas3 plugin manifest. Users without a researcher role (dataset
 * researcher / tenant viewer) are sent to the portal, except from their account
 * page, which the portal's "My account" opens for every user.
 */
(function () {
  "use strict";

  var TOKEN_KEY = "bearerToken";
  var GUARD_TS = "atlas_login_guard_ts";
  var LOOP_GUARD_MS = 8000; // don't bounce more than once per ~8s (loop safety)

  // Feature flag -> the plugin id it gates in config/plugins.json. Dropping the
  // entry (rather than hiding its menu item) also stops the plugin being loaded.
  var PLUGIN_GATES = { sibyl: "studies-plugin", dataExploration: "patient-analytics" };

  function tokenValid(t) {
    if (!t) return false;
    try {
      var claims = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      return !!claims.exp && claims.exp * 1000 > Date.now() + 5000;
    } catch (e) {
      return false;
    }
  }

  function currentToken() {
    var t = localStorage.getItem(TOKEN_KEY);
    if (t) return t;
    var m = document.cookie.match(/(?:^|;\s*)bearerToken=([^;]+)/);
    if (!m) return null;
    var v = decodeURIComponent(m[1]);
    if (v.indexOf("Bearer ") === 0) v = v.slice(7);
    // Promoted to localStorage, which is the only place Atlas3 looks
    // (initializeFromStorage). Signing in to the portal leaves this cookie
    // behind, so without this the guard sees a valid token, skips the bounce
    // through /atlas-login/, and Atlas then loads with nothing to authenticate
    // with -- logged out, with no error and no way to recover but to wait for
    // the cookie to expire. Reading the cookie to decide "logged in" and not
    // storing it where the reader looks is the whole of that bug.
    try { localStorage.setItem(TOKEN_KEY, v); } catch (e) { /* private mode */ }
    return v;
  }

  var hash = location.hash || "";
  // Atlas3 fell into WebAPI's native OIDC (HS256, trex-rejected, malformed URL).
  //
  // Both spellings, because that flow lands on this route with either a raw
  // `token=` or an authorization `code=`, and neither belongs here: sign-in goes
  // through /atlas-login/, which leaves nothing on the welcome route. Matching
  // only `token=` let the `code=` variant through undetected -- no bounce, no
  // error, and a session that had just been cleared, so the user sat logged out
  // with no way back. Observed after a failed /trex-token exchange.
  var onBrokenWelcome = /#\/welcome[&?](token|code)=/.test(hash);

  var token = currentToken();
  // One flag request feeds both gates. Wrapping fetch has to happen synchronously,
  // before Atlas3's module script runs, so the manifest gate is installed here
  // rather than inside the logged-in branch below.
  var activeToken = !onBrokenWelcome && tokenValid(token) ? token : null;
  var flags = fetchFlags(activeToken);
  gatePluginManifest(flags, usePortalDisclaimer(activeToken));

  if (!activeToken && onPublicPage()) {
    // Signed out, the data source catalogue and public datasets' pages are the only
    // public pages: sign in when no dataset is public, or this one is not. Atlas
    // changes pages without reloading, so reload when the user leaves them: this
    // guard then runs again and sends them to sign-in.
    fetch("/d2e/system-portal/dataset/public/list")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (list) {
        if (!Array.isArray(list)) return; // no answer: the page shows its own error
        var shown = list.filter(shownInCatalogue);
        var id = datasetId();
        if (shown.length === 0 || (id && !shown.some(function (d) { return d.id === id; }))) signIn();
      })
      .catch(function () { /* no answer: the page shows its own error */ });
    // Another dataset needs the public check again, so reload for that too.
    var loadedId = datasetId();
    ["hashchange", "popstate", "single-spa:routing-event"].forEach(function (event) {
      window.addEventListener(event, function () {
        var id = datasetId();
        if (!onPublicPage() || (id && id !== loadedId)) location.reload();
      });
    });
  } else if (!activeToken) {
    signIn();
  } else {
    // The bounce worked, so the next sign-in (another user, seconds later) may bounce again.
    sessionStorage.removeItem(GUARD_TS);
    // Logged in: enforce the admin feature flags (Setup -> Feature flags).
    enforceFeatures(flags);
    // Atlas is the researcher portal: same roles as the retired one.
    enforceResearcherRole(token);
  }

  // Only dataset researchers and tenant viewers may use Atlas (the portal's
  // canAccessResearcherPortal). Everyone else goes to the portal, which routes
  // them to the admin/ETL portal or "no access" and never back to /atlas. The
  // account page is the exception; Atlas routes without reloading, so they are
  // sent to the portal as soon as they leave it.
  function enforceResearcherRole(token) {
    var sub;
    try {
      sub = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub;
    } catch (e) {
      return;
    }
    if (!sub) return;
    fetch("/d2e/usermgmt/api/user-group/list", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ userId: sub })
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (g) {
        if (!g) return;
        var isResearcher = (g.alp_role_study_researcher || []).length > 0;
        var isTenantViewer = (g.alp_role_tenant_viewer || []).length > 0;
        if (isResearcher || isTenantViewer) return;
        if (!onAccountPage()) {
          location.replace("/d2e/portal");
          return;
        }
        ["hashchange", "popstate", "single-spa:routing-event"].forEach(function (event) {
          window.addEventListener(event, function () {
            if (!onAccountPage()) location.replace("/d2e/portal");
          });
        });
      })
      .catch(function () { /* no answer: leave the user where they are */ });
  }

  function signIn() {
    var last = parseInt(sessionStorage.getItem(GUARD_TS) || "0", 10);
    if (Date.now() - last > LOOP_GUARD_MS) {
      sessionStorage.setItem(GUARD_TS, String(Date.now()));
      // Strip the broken welcome token; return to a sane route after re-auth.
      // landing-redirect.js owns the landing route; the literal is the pre-existing
      // fallback, used only if that script is ever not injected.
      var landing = window.D2E_ATLAS_LANDING_HASH || "#/cohorts";
      var ret = onBrokenWelcome || !hash ? landing : hash;
      location.replace("/atlas-login/?redirectUrl=" + encodeURIComponent(ret));
    }
  }

  // The catalogue (also the bare /atlas/, which Atlas3 sends there) or a dataset's page.
  function onPublicPage() {
    return /^(#\/?|#\/plugins\/datasources(\/[^/?#]+)?\/?)?$/.test(location.hash);
  }

  // The datasource plugin's isOverviewDataset: the catalogue shows only these types.
  function shownInCatalogue(d) {
    return d.type === "webapi" || (d.type || "").indexOf("hana") === 0 || d.schemaOption === "no_cdm";
  }

  function datasetId() {
    var m = location.hash.match(/^#\/plugins\/datasources\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function onAccountPage() {
    return /^#\/plugins\/account(\/|$)/.test(location.hash);
  }

  function isDisabled(list, name) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].feature === name) return list[i].isEnabled === false;
    }
    return false;
  }

  // Only an explicit isEnabled wins. An unreadable list or an unknown flag reads as
  // off, because every plugin gate here ships defaultEnabled: false.
  function isEnabled(list, name) {
    if (!Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].feature === name) return list[i].isEnabled === true;
    }
    return false;
  }

  function fetchFlags(token) {
    if (!token) return Promise.resolve(null);
    return fetch("/d2e/system-portal/feature/list", { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  // Decide before Atlas reads the manifest, including on direct links into a plugin.
  // A previous portal acceptance suppresses both prompts for this session.
  // Resolves to the showLicenseAgreement override, or null to keep Atlas's setting.
  async function usePortalDisclaimer(token) {
    if (!token) return null;
    try {
      var types = encodeURIComponent(JSON.stringify(["disclaimer-display", "disclaimer", "disclaimer-source"]));
      var response = await fetch("/d2e/system-portal/config/types?types=" + types, {
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return null;
      var config = await response.json();
      var display = config["disclaimer-display"] === "1";
      var text = config.disclaimer?.trim();
      // Saved before the source choice existed: a displayed text was the custom disclaimer.
      var source = config["disclaimer-source"] || (display && text ? "custom" : null);
      if (source === "atlas") return display;
      if (source !== "custom" || (display && !text)) return null;
      if (display && text && sessionStorage.getItem("disclaimer-accepted") !== "true") {
        var dialog = await import("./disclaimer.js");
        await dialog.showDisclaimer(config.disclaimer);
      }
      return false;
    } catch (error) {
      console.warn("Could not load D2E disclaimer, retaining Atlas license agreement", error);
      return null;
    }
  }

  function enforceFeatures(flags) {
    flags.then(function (list) {
      // Fail open: an unreadable flag list must not bounce users out of Atlas.
      if (!Array.isArray(list)) {
        var s = document.createElement("style");
        s.textContent = '[data-testid="plugin-fab-pythia-plugin"]{display:none!important}';
        document.head.appendChild(s);
        return;
      }
      // "atlas" disabled -> block direct /atlas access, bounce to the portal.
      if (isDisabled(list, "atlas")) { location.replace("/d2e/portal"); return; }
      // "pythia" disabled -> hide the Pythia FAB via a global style.
      if (isDisabled(list, "pythia")) {
        var s = document.createElement("style");
        s.textContent = '[data-testid="plugin-fab-pythia-plugin"]{display:none!important}';
        document.head.appendChild(s);
      }
    });
  }

  // Atlas3 reads config/plugins.json at boot to decide which plugins to mount and
  // which menu items to render. Drop the gated entries from that response so a
  // disabled plugin is neither loaded nor listed.
  function gatePluginManifest(flags, portalDisclaimer) {
    var origFetch = window.fetch;
    window.fetch = function (input) {
      var url = String(typeof input === "string" ? input : (input && input.url) || "");
      var res = origFetch.apply(this, arguments);
      if (!/config\/plugins\.json(\?|$)/.test(url)) return res;
      return Promise.all([res, flags, portalDisclaimer]).then(function ([r, list, showLicenseAgreement]) {
        if (!r.ok) return r;
        return r
          .clone()
          .json()
          .then(function (manifest) {
            // The manifest is either a bare plugin array (legacy) or
            // {version, plugins: [...], settings} (plugins.standalone.json).
            var plugins = Array.isArray(manifest) ? manifest : manifest && manifest.plugins;
            if (!Array.isArray(plugins)) return r;
            var kept = plugins.filter(function (p) {
              for (var flag in PLUGIN_GATES) {
                if (PLUGIN_GATES[flag] === (p && p.id)) return isEnabled(list, flag);
              }
              return true;
            });
            var body = Array.isArray(manifest) ? kept : Object.assign({}, manifest, { plugins: kept });
            if (typeof showLicenseAgreement === "boolean" && !Array.isArray(body)) {
              body.settings = Object.assign({}, body.settings, { showLicenseAgreement: showLicenseAgreement });
            }
            return new Response(JSON.stringify(body), {
              status: r.status,
              statusText: r.statusText,
              headers: r.headers
            });
          })
          .catch(function () { return r; });
      });
    };
  }
})();
