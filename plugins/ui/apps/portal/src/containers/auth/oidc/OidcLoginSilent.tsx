import { FC, useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useOidcAccessToken, useOidcIdToken } from "@axa-fr/react-oidc";
import { api } from "../../../axios/api";
import { config } from "../../../config";
import { useToken, useUser } from "../../../contexts";
import { useDisclaimerHook } from "../../../hooks/useDisclaimer";
import env from "../../../env";
import { refreshAuthToken } from "../auth";
import { getOidcTokenPayload } from "./oidc";

const subProp = env.REACT_APP_IDP_SUBJECT_PROP;

const MAX_REFRESH_ATTEMPTS = 3;
const REFRESH_RETRY_DELAY_MS = 1500;

// Portal access gate, mirroring contexts/.../use-user.ts.
const hasPortalAccess = (userGroups?: { alp_role_study_researcher?: string[]; alp_role_tenant_viewer?: string[] }) =>
  (userGroups?.alp_role_study_researcher?.length || 0) > 0 || (userGroups?.alp_role_tenant_viewer?.length || 0) > 0;

interface OidcLoginSilentProps {
  onReady?: () => void;
}

let lastSubject: string | undefined;
let bootstrapSettled = false;
let bootstrapFailed = false;
let lastAttemptedAccessTokenIat: number | null | undefined = null;

export const OidcLoginSilent: FC<OidcLoginSilentProps> = ({ onReady }) => {
  const navigate = useNavigate();
  const { idToken, idTokenPayload } = useOidcIdToken();
  const { accessTokenPayload } = useOidcAccessToken();
  const { setIdToken, setIdTokenClaim } = useToken();
  const { setUserGroup, clearUser } = useUser();
  useDisclaimerHook();

  const loggedIn = useCallback(
    async (idpUserId: string, isFirstLogin: boolean, federated: boolean) => {
      try {
        let userGroups = await api.userMgmt.getUserGroupList(idpUserId, true);
        // A database-backed response can already show a federated grant while
        // WebAPI still sees the pre-sync token. Renew before publishing access.
        if (isFirstLogin) {
          for (let attempt = 0; attempt < MAX_REFRESH_ATTEMPTS; attempt++) {
            if (hasPortalAccess(userGroups) && !(federated && attempt === 0)) break;
            if (attempt > 0) await new Promise<void>((resolve) => setTimeout(resolve, REFRESH_RETRY_DELAY_MS));
            const renewed = await refreshAuthToken();
            if (federated && !renewed) throw new Error("Federated token renewal failed");
            lastAttemptedAccessTokenIat = ((await getOidcTokenPayload()) as { iat?: number } | undefined)?.iat;
            userGroups = await api.userMgmt.getUserGroupList(idpUserId, true);
          }
        }
        setUserGroup(idpUserId, userGroups);

        await api.userMgmt.syncWebApiRoles().catch((err) => console.warn("WebAPI role sync failed", err));
      } catch (err: any) {
        console.error("Error getting user info on login", err);
        bootstrapFailed = true;
        clearUser();
        navigate(err?.status === 403 ? config.ROUTES.noAccess : config.ROUTES.logout);
      }
    },
    [navigate, setUserGroup, clearUser]
  );

  const federated = Boolean((accessTokenPayload as { idp_provider?: string } | undefined)?.idp_provider);
  const accessTokenIat = (accessTokenPayload as { iat?: number } | undefined)?.iat;

  useEffect(() => {
    setIdToken(idToken);
    setIdTokenClaim(idTokenPayload);

    const idpUserId = idTokenPayload?.[subProp];
    const isNewToken = accessTokenIat !== lastAttemptedAccessTokenIat;
    const needsSync = idpUserId && (isNewToken || lastSubject !== idpUserId);

    if (needsSync) {
      const isFirstLogin = lastSubject !== idpUserId || bootstrapFailed;
      lastSubject = idpUserId;
      bootstrapFailed = false;
      lastAttemptedAccessTokenIat = accessTokenIat;
      loggedIn(idpUserId, isFirstLogin, federated).finally(() => {
        bootstrapSettled = true;
        onReady?.();
      });
      return;
    }

    if (bootstrapSettled) {
      onReady?.();
    }
  }, [idToken, idTokenPayload, accessTokenIat, federated, loggedIn, onReady]);

  return null;
};
