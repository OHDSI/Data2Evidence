import React, { FC, useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { OidcProvider, useOidc } from "@axa-fr/react-oidc";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { Feedback, Loader, Snackbar } from "@portal/components";
import { Login } from "../Login";
import { Redirect } from "../Redirect";
import { hasIdTokenHint } from "../auth";
import { PrivateApp, RedirectToAtlas } from "../../../apps/PrivateApp";
import { api } from "../../../axios/api";
import { Study } from "../../../types";
import { AppProvider, usePostLoginRedirectUri, useTranslation } from "../../../contexts";
import { i18nKeys } from "../../../contexts/app-context/states";
import { isValidRedirectUrl } from "../../../utils";
import { OidcAuthenticating } from "./OidcAuthenticating";
import { OidcError } from "./OidcError";
import { OidcCallbackSuccess } from "./OidcCallbackSuccess";
import { OidcSessionLost } from "./OidcSessionLost";
import { SessionIdleGuard, parseIdleTimeoutMs, startIdleClockOnSignIn } from "./SessionIdleGuard";
import { getOidcTokenPayload } from "./oidc";
import { normalizeEndSessionEndpoint } from "./endSessionEndpoint";
import { dropAtlasSessionOfAnotherUser, getOidcToken } from "./oidc";
import { useLogoutWithoutTokens } from "./useLogoutWithoutTokens";
import env from "../../../env";
import { config } from "../../../config";

let oidcConfig: any;
try {
  oidcConfig = normalizeEndSessionEndpoint(
    JSON.parse(env.REACT_APP_IDP_OIDC_CONFIG.replaceAll("{window.location.origin}", window.location.origin))
  );
} catch (err) {
  console.error(`Error when reading ${env.REACT_APP_IDP_OIDC_CONFIG}`);
}

// Atlas's datasource plugin (isOverviewDataset) shows only these dataset types.
const shownInAtlasCatalogue = (d: Study) => {
  const type = String(d.type ?? "");
  return type === "webapi" || type.startsWith("hana") || d.schemaOption === "no_cdm";
};

// Signed out on the portal root (where sign-out lands): Atlas's public data
// source catalogue if any dataset is public, otherwise sign-in.
const SignedOutRoot: FC = () => {
  const [hasPublic, setHasPublic] = useState<boolean>();

  useEffect(() => {
    api.systemPortal
      .getPublicDatasets()
      .then((datasets) => setHasPublic(datasets.some(shownInAtlasCatalogue)))
      .catch(() => setHasPublic(false));
  }, []);

  if (hasPublic === undefined) return <Loader />;
  return hasPublic ? <RedirectToAtlas /> : <Login />;
};

const idleTimeoutMs = parseIdleTimeoutMs(env.REACT_APP_SESSION_IDLE_TIMEOUT_MINUTES);

const OidcAppInternal: FC = () => {
  const { changeLocale, locale } = useTranslation();
  const { isAuthenticated } = useOidc();
  const location = useLocation();
  const { setPostLoginRedirectUri } = usePostLoginRedirectUri();

  useEffect(() => {
    if (!isAuthenticated && isValidRedirectUrl(location.pathname)) {
      setPostLoginRedirectUri(location.pathname + location.search + location.hash);
    }
  }, [location.pathname, location.search, location.hash, isAuthenticated, setPostLoginRedirectUri]);

  useEffect(() => {
    if (locale && locale !== "default") {
      changeLocale(locale);
    } else if (env.REACT_APP_LOCALE) {
      changeLocale(env.REACT_APP_LOCALE);
    }
  }, []);

  const loggingOutWithoutTokens = !isAuthenticated && location.pathname === config.ROUTES.logout;

  useLogoutWithoutTokens(
    loggingOutWithoutTokens,
    oidcConfig?.authority_configuration?.end_session_endpoint,
    oidcConfig?.client_id
  );

  if (loggingOutWithoutTokens) {
    return null;
  }

  if (!isAuthenticated) {
    // Silent sign-in with ?id_token_hint; root → SignedOutRoot; else login.
    if (hasIdTokenHint()) return <Redirect />;
    if (location.pathname === "/") return <SignedOutRoot />;
    return <Login />;
  }

  return (
    <>
      <PrivateApp />
      {idleTimeoutMs && <SessionIdleGuard idleTimeoutMs={idleTimeoutMs} />}
    </>
  );
};

const idpRelyingParty = env.REACT_APP_IDP_RELYING_PARTY;
const idpRequiredClaim = env.REACT_APP_IDP_REQUIRED_CLAIM;
const TOKEN_EVENTS = ["token_aquired", "token_renewed"];

const handleSessionLost = () => window.location.reload();

export const OidcApp: FC = () => {
  const { getText } = useTranslation();
  const [feedback, setFeedback] = useState<Feedback>({});

  const handleOidcEvent = useCallback(
    async (_configuration: string, name: string, _data: any) => {
      if (name === "token_aquired") {
        if (idleTimeoutMs) startIdleClockOnSignIn(idleTimeoutMs);
        dropAtlasSessionOfAnotherUser((await getOidcTokenPayload())?.sub);
      }

      if (TOKEN_EVENTS.includes(name) && idpRelyingParty === "azure" && idpRequiredClaim) {
        try {
          const decoded = await getOidcTokenPayload();
          if (decoded && !(idpRequiredClaim in decoded)) {
            setFeedback({
              type: "error",
              message: getText(i18nKeys.OIDC_TOKEN__THIRD_PARTY_TOKEN_MISSING),
            });
          }
        } catch {
          console.error("Unable to get decoded token");
        }
      }

      if (TOKEN_EVENTS.includes(name)) {
        try {
          const accessToken = await getOidcToken(false);
          if (accessToken) {
            window.dispatchEvent(new CustomEvent("oidc:token_refreshed", { detail: { accessToken } }));
          }
        } catch (e) {
          console.error("Unable to retrieve refreshed access token", e);
        }
      }
    },
    [setFeedback]
  );

  return (
    <OidcProvider
      configuration={oidcConfig}
      authenticatingComponent={OidcAuthenticating}
      authenticatingErrorComponent={OidcError}
      callbackSuccessComponent={OidcCallbackSuccess}
      sessionLostComponent={OidcSessionLost}
      onSessionLost={handleSessionLost}
      onEvent={handleOidcEvent}
    >
      <LocalizationProvider dateAdapter={AdapterDayjs}>
        <AppProvider>
          <Snackbar
            type={feedback?.type}
            handleClose={() => setFeedback({})}
            message={feedback?.message}
            description={feedback?.description}
            visible={feedback?.message != null}
          />
          <OidcAppInternal />
        </AppProvider>
      </LocalizationProvider>
    </OidcProvider>
  );
};
