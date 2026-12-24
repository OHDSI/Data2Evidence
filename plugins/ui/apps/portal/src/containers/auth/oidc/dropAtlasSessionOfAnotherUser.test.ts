import { dropAtlasSessionOfAnotherUser } from "./oidc";

const jwt = (sub: string) =>
  `h.${btoa(JSON.stringify({ sub, exp: 9999999999 }))
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")}.s`;

const ATLAS_KEYS = ["bearerToken", "atlas_refresh_token", "atlas_id_token", "atlas_username"];

const seedAtlas = (sub: string) => {
  localStorage.setItem("bearerToken", jwt(sub));
  localStorage.setItem("atlas_refresh_token", "rt");
  localStorage.setItem("atlas_id_token", "id");
  localStorage.setItem("atlas_username", sub);
};

describe("dropAtlasSessionOfAnotherUser", () => {
  beforeEach(() => {
    localStorage.clear();
    document.cookie = "bearerToken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  });

  it("drops Atlas's session when a different user signs in to the portal", () => {
    seedAtlas("alice");
    localStorage.setItem("d2e.session.lastActivity", "1");
    dropAtlasSessionOfAnotherUser("bob");
    ATLAS_KEYS.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
    expect(localStorage.getItem("d2e.session.lastActivity")).toBe("1");
  });

  it("keeps Atlas's session for the same user", () => {
    seedAtlas("alice");
    dropAtlasSessionOfAnotherUser("alice");
    ATLAS_KEYS.forEach((key) => expect(localStorage.getItem(key)).not.toBeNull());
  });

  it("checks the cookie Atlas falls back to", () => {
    document.cookie = `bearerToken=${encodeURIComponent(`Bearer ${jwt("alice")}`)}; path=/`;
    dropAtlasSessionOfAnotherUser("bob");
    expect(document.cookie).not.toContain("bearerToken=B");
  });

  it("does nothing without a portal subject or an Atlas token", () => {
    seedAtlas("alice");
    dropAtlasSessionOfAnotherUser(undefined);
    expect(localStorage.getItem("bearerToken")).not.toBeNull();
    localStorage.clear();
    expect(() => dropAtlasSessionOfAnotherUser("bob")).not.toThrow();
  });
});
