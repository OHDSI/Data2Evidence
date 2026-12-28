import { VanillaOidc } from "@axa-fr/react-oidc/dist/vanilla/vanillaOidc";
import { AccessTokenPayload } from "../../../types";

export const getOidcToken = async (redirect = true): Promise<string | void> => {
  const getOidc = VanillaOidc.get;
  const oidc = getOidc();

  try {
    const uaaToken = await oidc.getValidTokenAsync();
    return uaaToken?.tokens?.accessToken;
  } catch (err) {
    console.error("[getOidcToken]", err);
    if (redirect) {
      await oidc.logoutAsync();
    }
  }
};

export const getOidcTokenPayload = async (): Promise<AccessTokenPayload | undefined> => {
  const getOidc = VanillaOidc.get;
  const oidc = getOidc();

  try {
    const uaaToken = await oidc.getValidTokenAsync();
    return uaaToken?.tokens?.accessTokenPayload as AccessTokenPayload;
  } catch (err) {
    console.error("[getOidcTokenPayload]", err);
  }
};

export const refreshOidcToken = async (): Promise<string | void> => {
  const getOidc = VanillaOidc.get;
  const oidc = getOidc();

  try {
    await oidc.renewTokensAsync();
    const uaaToken = await oidc.getValidTokenAsync();
    return uaaToken?.tokens?.accessToken;
  } catch (err) {
    console.error("[refreshOidcToken]", err);
  }
};

const expireCookie = (name: string): void => {
  const host = window.location.hostname;
  for (const path of ["/", "/d2e", "/atlas", "/WebAPI"]) {
    for (const domain of ["", host, `.${host}`]) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}${
        domain ? `; domain=${domain}` : ""
      }`;
    }
  }
};

const clearAllCookies = (): void => {
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (name) expireCookie(name);
  }
};

const ATLAS_TOKEN_KEY = "bearerToken";
const ATLAS_SESSION_KEYS = [ATLAS_TOKEN_KEY, "atlas_refresh_token", "atlas_id_token", "atlas_username"];

const tokenSubject = (token: string | null | undefined): string | undefined => {
  try {
    const payload = token!.replace(/^Bearer /, "").split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).sub;
  } catch {
    return undefined;
  }
};

// Atlas signs in on its own and keeps its token until it expires, so without this a
// different user signing in to the portal in this browser would see Atlas as the last one.
export const dropAtlasSessionOfAnotherUser = (portalSubject: string | undefined): void => {
  if (!portalSubject) return;
  const cookie = document.cookie.match(/(?:^|;\s*)bearerToken=([^;]+)/);
  const atlasToken = localStorage.getItem(ATLAS_TOKEN_KEY) ?? (cookie ? decodeURIComponent(cookie[1]) : null);
  const atlasSubject = tokenSubject(atlasToken);
  if (!atlasSubject || atlasSubject === portalSubject) return;
  ATLAS_SESSION_KEYS.forEach((key) => localStorage.removeItem(key));
  expireCookie(ATLAS_TOKEN_KEY);
};

export const oidcLogout = async (): Promise<void> => {
  const getOidc = VanillaOidc.get;
  const oidc = getOidc();

  try {
    sessionStorage.setItem("is_logout", "1");
    clearAllCookies();
    await oidc.logoutAsync(`${window.location.origin}/d2e/portal`);
  } catch (err) {
    console.error("[oidcLogout]", err);
  }
};

// Ends the trex engine session from its cookie when this tab holds no portal tokens,
// e.g. after an idle logout from Atlas; without it /logout would fall through to /login.
export const logoutWithoutTokens = (endSessionEndpoint: string | undefined, clientId: string | undefined): void => {
  // Atlas signs in as the same client, so its id token lets trex skip the logout confirmation.
  // Atlas's idle guard also keeps it in this tab, as a portal tab may have cleared localStorage meanwhile.
  const idTokenHint = localStorage.getItem("atlas_id_token") ?? sessionStorage.getItem("d2e.logout.idTokenHint");
  localStorage.clear();
  sessionStorage.clear();
  clearAllCookies();
  const home = `${window.location.origin}/d2e/portal`;
  if (!endSessionEndpoint || !clientId) {
    window.location.replace(home);
    return;
  }
  const url = new URL(endSessionEndpoint);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("post_logout_redirect_uri", home);
  if (idTokenHint) url.searchParams.set("id_token_hint", idTokenHint);
  window.location.replace(url.toString());
};

export const isOidcAuthenticated = () => {
  const getOidc = VanillaOidc.get;
  const oidc = getOidc();
  if (!!oidc) return oidc.tokens !== null;
  else return false;
};
