// Atlas owns renewal. Plugins supply operations and data, never URLs or headers.
(function () {
  "use strict";
  // Capture before the legacy stale-token guard can replay a denied request.
  const fetch = window.fetch.bind(window);
  const endpoint = "/trex/d2e/session";
  const options = { credentials: "same-origin", redirect: "error", cache: "no-store" };
  const current = () => localStorage.getItem("bearerToken");
  let capability;
  let pending;
  let source;
  let active;
  let closed = false;

  async function enabled() {
    const response = await fetch("/trex/d2e/capabilities", options);
    if (response.status === 404) return false; // older trex
    if (!response.ok) throw new Error("Host capability check failed");
    return (await response.json()).browserSession === true;
  }

  async function revoke(session) {
    if (!session) return;
    await fetch(endpoint, {
      ...options, method: "DELETE", keepalive: true,
      headers: { "x-d2e-session": session.handle },
    });
  }

  async function open(token) {
    const response = await fetch(endpoint, {
      ...options, method: "POST",
      headers: { Authorization: "Bearer " + token, "x-d2e-session": "create" },
    });
    if (!response.ok) throw new Error("Host session failed (" + response.status + ")");
    const session = await response.json();
    if (!session.handle || !(session.expires > Date.now())) throw new Error("Invalid host session");
    if (closed || current() !== token) {
      if (closed) await revoke(session);
      throw new Error("Host session changed");
    }
    return session;
  }

  async function sessionFor(token) {
    if (source !== token) {
      source = token;
      active = pending = undefined;
    }
    if (active && active.expires > Date.now() + 5000) return active;
    const request = pending ??= open(token);
    try {
      const session = await request;
      if (pending === request) active = session;
      return session;
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  window.ohdsiRequest = async function (operation, params = {}) {
    let path, init = {};
    if (operation === "graphql") {
      path = "/trex/graphql";
      init = { method: "POST", body: JSON.stringify({ query: params.query, variables: params.variables }) };
    } else if (operation === "cohorts") {
      path = "/WebAPI/cohortdefinition";
    } else if (operation === "cohort" && Number.isSafeInteger(params.id) && params.id > 0) {
      path = "/WebAPI/cohortdefinition/" + params.id;
    } else {
      throw new Error("Unknown host operation");
    }
    if (!await (capability ??= enabled())) return undefined;
    const token = current();
    if (!token || closed) throw new Error("No host session");
    const session = await sessionFor(token);
    if (closed || token !== current()) throw new Error("Host session changed");
    const headers = { "x-d2e-session": session.handle };
    if (init.body) headers["Content-Type"] = "application/json";
    const response = await fetch(path, { ...options, ...init, headers });
    if (response.status === 401 && active === session) active = undefined;
    if (closed || token !== current()) throw new Error("Host session changed");
    return response;
  };

  window.ohdsiSignOut = function () {
    closed = true;
    const session = active;
    source = active = pending = undefined;
    return revoke(session);
  };
  window.addEventListener("storage", (event) => {
    if ((event.key === null || event.key === "bearerToken") && !current()) {
      window.ohdsiSignOut().catch(() => {});
    }
  });
})();
