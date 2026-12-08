import React, { FC } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { config } from "../../../config";
import { isSingleSpaAppRoute } from "../../../utils";

interface NotFoundRedirectProps {
  /** The portal section whose routes this catches, e.g. "researcher". Omit at the top level. */
  section?: string;
  /** Routes of that section's single-spa apps, which React Router does not know about. */
  appRoutes?: string[];
}

/**
 * The element of a catch-all route: sends a URL the portal has no page for to
 * the "Page not found" page (#2261), unless a single-spa app owns it.
 *
 * `replace`, so Back skips the broken URL instead of returning to it.
 */
export const NotFoundRedirect: FC<NotFoundRedirectProps> = ({ section, appRoutes = [] }) => {
  const { pathname } = useLocation();
  const ownedByApp = section ? isSingleSpaAppRoute(pathname, section, appRoutes) : false;

  return ownedByApp ? null : <Navigate to={config.ROUTES.notFound} replace />;
};
