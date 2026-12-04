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
 * unknown.
 *
 * Matches whole path segments, as single-spa does when it decides to mount an
 * app (`matchesBasePath` in singleSpa/utils.ts): the app's route itself or a
 * page below it. The visibility check in Researcher, SystemAdmin and Etl uses
 * a looser substring match, so a URL such as `/researcher/notebook-typo` shows
 * the Notebooks container although no app mounts there. That URL gets the
 * not-found page instead of an endless spinner.
 */
export const isSingleSpaAppRoute = (pathname: string, section: string, appRoutes: string[]): boolean =>
  appRoutes.some((route) => {
    const base = `/${section}/${route}`;
    return pathname === base || pathname.startsWith(`${base}/`);
  });

/**
 * For URLs outside the router (index.tsx); inside it, `NotFoundRedirect`
 * navigates instead. `replace`, so Back skips the broken URL instead of
 * returning to it.
 */
export const redirectToNotFound = (): void => {
  window.location.replace(NOT_FOUND_URL);
};
