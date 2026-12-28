import { useEffect } from "react";
import { logoutWithoutTokens } from "./oidc";

// The redirect waits a tick so StrictMode's replayed effect cancels the first run; running
// twice would spend Atlas's id token on the first call and send the second without a hint.
export const useLogoutWithoutTokens = (
  active: boolean,
  endSessionEndpoint: string | undefined,
  clientId: string | undefined
): void => {
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => logoutWithoutTokens(endSessionEndpoint, clientId));
    return () => window.clearTimeout(timer);
  }, [active, endSessionEndpoint, clientId]);
};
