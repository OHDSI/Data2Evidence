import { config } from "../config";

/** The router's basename (index.tsx) and Vite's `base`. */
export const PORTAL_BASENAME = "/d2e/portal";

/** The portal's "Page not found" page (#2261), as a full URL path. */
export const NOT_FOUND_URL = `${PORTAL_BASENAME}${config.ROUTES.notFound}`;

/**
 * Where "Back to home page" and the logo go: the Data Sources list today.
 * Atlas3 redirects its "/" route to `theme.logoNavigateTo` in
 * plugins/atlas/plugins.standalone.json, so following `/atlas/` keeps this page,
 * the account menu's "Switch to Atlas" and Atlas3's own logo landing in the
 * same place if the homepage changes.
 */
export const HOMEPAGE_URL = "/atlas/";

/**
 * Whether the router can handle this URL. trex also serves the portal under
 * /portal/* (plugins/ui/package.json maps /portal to the portal build), and
 * there the router, whose basename is /d2e/portal, matches nothing and the
 * page stays empty.
 */
export const isUnderPortalBasename = (pathname: string): boolean =>
  pathname === PORTAL_BASENAME || pathname.startsWith(`${PORTAL_BASENAME}/`);

/**
 * Whether a single-spa app owns this URL. Those apps are shown by matching the
 * pathname outside React Router, so a catch-all route sees their URLs as
 * unknown. This mirrors the visibility check in Researcher, SystemAdmin and Etl
 * exactly, so a page that is shown is never treated as missing.
 */
export const isSingleSpaAppRoute = (pathname: string, section: string, appRoutes: string[]): boolean =>
  appRoutes.some((route) => pathname.includes(`/${section}/${route}`));

/**
 * For URLs outside the router (index.tsx); inside it, `NotFoundRedirect`
 * navigates instead. `replace`, so Back skips the broken URL instead of
 * returning to it.
 */
export const redirectToNotFound = (): void => {
  window.location.replace(NOT_FOUND_URL);
};
