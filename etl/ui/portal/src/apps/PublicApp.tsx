import { useEffect } from "react";
import { Loader } from "@portal/components";

// Keep the registered OIDC callback and consent flow in the existing portal.
export function PublicApp() {
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    window.location.replace("/d2e/portal" + pathname + search + hash);
  }, []);
  return <Loader />;
}
