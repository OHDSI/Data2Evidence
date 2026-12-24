import { logoutWithoutTokens } from "./oidc";

describe("logoutWithoutTokens", () => {
  const originalLocation = window.location;
  const replace = jest.fn();

  beforeEach(() => {
    replace.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { origin: "https://localhost:41100", replace },
    });
    localStorage.setItem("bearerToken", "atlas-token");
    localStorage.setItem("d2e.session.lastActivity", "1");
    sessionStorage.setItem("disclaimer-accepted", "true");
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
  });

  it("clears Atlas and portal state and ends the trex session", () => {
    logoutWithoutTokens("https://localhost:41100/trex/oidc/oauth2/end-session", "d2e-webapi");

    expect(localStorage.getItem("bearerToken")).toBeNull();
    expect(localStorage.getItem("d2e.session.lastActivity")).toBeNull();
    expect(sessionStorage.getItem("disclaimer-accepted")).toBeNull();
    const url = new URL(replace.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://localhost:41100/trex/oidc/oauth2/end-session");
    expect(url.searchParams.get("client_id")).toBe("d2e-webapi");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe("https://localhost:41100/d2e/portal");
    expect(url.searchParams.get("id_token_hint")).toBeNull();
  });

  it("passes Atlas's id token as the hint so trex skips the confirmation", () => {
    localStorage.setItem("atlas_id_token", "atlas-id-token");
    logoutWithoutTokens("https://localhost:41100/trex/oidc/oauth2/end-session", "d2e-webapi");
    expect(new URL(replace.mock.calls[0][0]).searchParams.get("id_token_hint")).toBe("atlas-id-token");
    expect(localStorage.getItem("atlas_id_token")).toBeNull();
  });

  it("uses the hint Atlas kept in this tab when another tab already cleared localStorage", () => {
    sessionStorage.setItem("d2e.logout.idTokenHint", "kept-id-token");
    logoutWithoutTokens("https://localhost:41100/trex/oidc/oauth2/end-session", "d2e-webapi");
    expect(new URL(replace.mock.calls[0][0]).searchParams.get("id_token_hint")).toBe("kept-id-token");
    expect(sessionStorage.getItem("d2e.logout.idTokenHint")).toBeNull();
  });

  it("goes to the portal home when there is no end-session endpoint", () => {
    logoutWithoutTokens(undefined, "d2e-webapi");
    expect(replace).toHaveBeenCalledWith("https://localhost:41100/d2e/portal");
  });
});
