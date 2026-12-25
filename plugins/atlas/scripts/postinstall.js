#!/usr/bin/env node
/**
 * Postinstall for the Atlas3 plugin: copy the prebuilt @ohdsi/atlas3 dist into
 * resources/atlas, overlay d2e runtime config (config-local.json, plugins.json),
 * and apply d2e branding. Served as-is at /atlas; no Atlas3 source changes.
 */

import { cpSync, mkdirSync, rmSync, existsSync, copyFileSync, readFileSync, writeFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { BUILDS } from './builds.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

const resourcesDir = join(rootDir, 'resources', 'atlas');
const atlasDistDir = join(rootDir, 'node_modules', '@ohdsi', 'atlas3', 'dist');

console.log('[postinstall] Setting up Atlas3 plugin resources...');

// D2E sign-in page (served at /d2e-login): where trex's OIDC provider sends a
// browser that has no session, since trex hosts no login UI of its own.
//
// Staged before the atlas3 check below, which exits on failure. This page is
// what every unauthenticated browser is redirected to, and it does not depend on
// atlas3 — leaving it after that exit meant a failed atlas3 fetch silently took
// the login page with it, turning the redirect into a 404.
const d2eLoginSrc = join(rootDir, 'd2e-login');
const d2eLoginDest = join(rootDir, 'resources', 'd2e-login');
if (existsSync(d2eLoginSrc)) {
  rmSync(d2eLoginDest, { recursive: true, force: true });
  mkdirSync(d2eLoginDest, { recursive: true });
  // Deno test files live alongside the page's source; they have no business
  // being served at /d2e-login, so exclude them from the copy.
  cpSync(d2eLoginSrc, d2eLoginDest, { recursive: true, filter: (src) => !src.endsWith('.test.mjs') });

  // The page's logo travels with it. Referencing it inside the atlas3 dist made
  // the sign-in page depend on a separate application's build output, so the
  // logo was simply missing wherever that dist was absent.
  const logoSrc = join(rootDir, 'd2e2.svg');
  if (existsSync(logoSrc)) {
    copyFileSync(logoSrc, join(d2eLoginDest, 'd2e2.svg'));
  } else {
    console.warn('[postinstall] d2e2.svg not found; the sign-in page will render without its logo');
  }
  console.log('[postinstall] Copied D2E login page to resources/d2e-login');
}

if (!existsSync(atlasDistDir)) {
  console.error('[postinstall] ERROR: @ohdsi/atlas3 dist not found at', atlasDistDir);
  console.error('[postinstall] Did the GitHub Packages install succeed? Ensure GITHUB_TOKEN is set (see .npmrc).');
  process.exit(1);
}

// Reset resources/atlas so a previous Atlas build doesn't bleed through.
rmSync(resourcesDir, { recursive: true, force: true });
mkdirSync(resourcesDir, { recursive: true });

// Copy the entire prebuilt Atlas3 dist (index.html, assets/, vendor/, config/, ...).
console.log('[postinstall] Copying @ohdsi/atlas3 dist to resources/atlas...');
cpSync(atlasDistDir, resourcesDir, { recursive: true });

// @ohdsi/atlas3 dist omits the single-spa + React UMD files its index.html loads
// to register the plugin runtime; supply them from node_modules.
const vendorDir = join(resourcesDir, 'vendor');
mkdirSync(vendorDir, { recursive: true });
const vendorFiles = [
  ['single-spa-vue/dist/system/single-spa-vue.js', 'single-spa-vue.js'],
  ['single-spa-react/lib/system/single-spa-react.js', 'single-spa-react.js'],
  ['react/umd/react.production.min.js', 'react.production.min.js'],
  ['react/umd/react.development.js', 'react.development.js'],
  ['react-dom/umd/react-dom.production.min.js', 'react-dom.production.min.js'],
  ['react-dom/umd/react-dom.development.js', 'react-dom.development.js'],
];
for (const [from, to] of vendorFiles) {
  const src = join(rootDir, 'node_modules', from);
  if (existsSync(src)) {
    copyFileSync(src, join(vendorDir, to));
  } else {
    console.warn('[postinstall] WARN: vendor file missing in node_modules:', from);
  }
}
console.log('[postinstall] Supplied single-spa/react vendor files for the Atlas3 plugin runtime');

// Only loaded when the portal's disclaimer is enabled and pending.
copyFileSync(join(rootDir, 'node_modules/markdown-it/dist/markdown-it.min.js'), join(vendorDir, 'markdown-it.min.js'));
for (const file of ['disclaimer.js', 'disclaimer.css']) {
  copyFileSync(join(rootDir, 'token-keeper', file), join(resourcesDir, file));
}

// Atlas3's built assets are served as published. Branding comes from
// settings.theme in plugins.standalone.json (OHDSI/Atlas3#184), and the WebAPI
// fixes this file used to graft into the bundle are upstream: the cache-status
// retry and concept-set tag snapshot in OHDSI/Atlas3#183, and the bare-int tag
// body in OHDSI/trex#212, which removed the reason to rewrite the request at
// all. Nothing here depends on the minified output any more, so an atlas3 bump
// can no longer silently stop applying.

// Overlay d2e runtime config: point Atlas3 at WebAPI through d2e.
const configLocalSrc = join(rootDir, 'config-local.json');
if (!existsSync(configLocalSrc)) {
  console.error('[postinstall] ERROR: config-local.json source not found at', configLocalSrc);
  process.exit(1);
}
copyFileSync(configLocalSrc, join(resourcesDir, 'config-local.json'));
console.log('[postinstall] Wrote resources/atlas/config-local.json');

// Overlay nav/theme/header config for the standalone /atlas serve.
const pluginsConfigSrc = join(rootDir, 'plugins.standalone.json');
if (existsSync(pluginsConfigSrc)) {
  mkdirSync(join(resourcesDir, 'config'), { recursive: true });
  copyFileSync(pluginsConfigSrc, join(resourcesDir, 'config', 'plugins.json'));
  console.log('[postinstall] Wrote resources/atlas/config/plugins.json (from plugins.standalone.json)');
}

// Make the d2e logo referenced by the portal config available under /atlas/config.
const logoSrc = join(rootDir, 'd2e2.svg');
if (existsSync(logoSrc)) {
  mkdirSync(join(resourcesDir, 'config'), { recursive: true });
  copyFileSync(logoSrc, join(resourcesDir, 'config', 'd2e2.svg'));
}

// Make the d2e portal landing illustration (LandingView hero image) available
// under /atlas/config; see the LandingView repoint above.
const landingImageSrc = join(rootDir, 'landing-page-illustration.svg');
if (existsSync(landingImageSrc)) {
  mkdirSync(join(resourcesDir, 'config'), { recursive: true });
  copyFileSync(landingImageSrc, join(resourcesDir, 'config', 'landing-page-illustration.svg'));
} else {
  // The LandingView repoint above unconditionally points at this file, so a
  // missing source means a broken landing image — surface it loudly.
  console.warn('[postinstall] WARN: landing-page-illustration.svg missing at', landingImageSrc, '- landing image will 404');
}

// Helper scripts injected into Atlas3's index.html:
//  - landing-redirect.js: sends Atlas3's welcome route to Data Sources. First,
//    because it publishes the landing route login-guard.js returns users to.
//  - login-guard.js: silent-SSO guard; blocks the WebAPI HS256 fallback.
//  - token-keeper.js: refreshes the Logto bearerToken before expiry.
//  - stale-token-guard.js: reactively refreshes when usermgmt reports the token
//    predates a role change (AUTHZ_STALE_TOKEN); must follow token-keeper.js,
//    whose window.__atlasTokenKeeper.refresh it calls.
//  - branding.js: keeps the browser tab title on the d2e portal's title.
//  - idle-guard.js: applies the portal's idle timeout while the user is in Atlas3.
//  - account-menu.js: replaces Atlas3's own Sign Out, which leaves the D2E
//    session signed in, with the account plugin's "Sign out" in its position.
// Injected in this order: each is appended before </head>, so the array order is
// the execution order, and login-guard.js reads a global the first one sets.
const headScripts = ['landing-redirect.js', 'login-guard.js', 'token-keeper.js', 'stale-token-guard.js', 'datasource-picker.js', 'branding.js', 'idle-guard.js', 'account-menu.js'];
let indexHtml = readFileSync(join(resourcesDir, 'index.html'), 'utf8');
let indexChanged = false;

// Browser tab branding: show the d2e portal's title and favicon rather than
// Atlas3's. Atlas3 links /favicon.ico, which nothing serves at the site root.
const brandedHtml = indexHtml
  .replace(/<title>[^<]*<\/title>/, '<title>Data2Evidence</title>')
  .replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="/d2e/portal/assets/favicon.ico">');
if (brandedHtml !== indexHtml) {
  indexHtml = brandedHtml;
  indexChanged = true;
}
for (const script of headScripts) {
  const src = join(rootDir, 'token-keeper', script);
  if (!existsSync(src)) continue;
  copyFileSync(src, join(resourcesDir, script));
  if (!indexHtml.includes(script)) {
    indexHtml = indexHtml.replace('</head>', `    <script src="./${script}"></script>\n  </head>`);
    indexChanged = true;
  }
}
if (indexChanged) writeFileSync(join(resourcesDir, 'index.html'), indexHtml);
console.log('[postinstall] Injected helper scripts into Atlas3 index.html');

// Standalone login bridge (served at /atlas-login): copy the static page that
// performs a Logto OIDC login and seeds localStorage.bearerToken for Atlas3.
const loginSrc = join(rootDir, 'login-bridge');
const loginDest = join(rootDir, 'resources', 'login');
if (existsSync(loginSrc)) {
  rmSync(loginDest, { recursive: true, force: true });
  mkdirSync(loginDest, { recursive: true });
  cpSync(loginSrc, loginDest, { recursive: true });
  console.log('[postinstall] Copied login bridge to resources/login');
}

// Table-driven plugin loader: copy each published SystemJS plugin's dist into
// resources/atlas/plugins/<id>/ and apply any endpoint repoints. Mirrors how
// @ohdsi/atlas3 itself is staged; see plugins.standalone.json for registration.
const PLUGINS = [
  {
    pkg: '@ohdsi/pythia-plugin',
    id: 'pythia-plugin',
    // Point the chat endpoint at the agent fn served by trex at /d2e/agent.
    repoints: [['/WebAPI/trexsql/agent', '/d2e/agent']],
  },
  {
    pkg: '@ohdsi/results-viewer',
    id: 'results-viewer',
    repoints: [],
  },
  { pkg: '@ohdsi/strategus-plugin', id: 'strategus-plugin', repoints: [] },
  { pkg: '@ohdsi/notebook-plugin', id: 'notebook-plugin', repoints: [] },
  { pkg: '@ohdsi/network-plugin', id: 'network-plugin', repoints: [] },
  { pkg: '@ohdsi/studies-plugin', id: 'studies-plugin', repoints: [] },
  { pkg: '@data2evidence/atlas-data-quality', id: 'data-quality', repoints: [] },
  { pkg: '@data2evidence/atlas-account', id: 'account', repoints: [] },
];

const LOCAL_PLUGINS = BUILDS.filter((b) => b.stage).map((b) => ({ dir: join(b.dir, b.out), id: b.stage }));

function stagePlugin(src, id, repoints, label) {
  const dest = join(resourcesDir, 'plugins', id);
  if (!existsSync(src)) {
    console.warn(`[postinstall] WARN: ${label} dist not found at ${src}; skipping ${id}`);
    return;
  }
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true });
  const entry = join(dest, 'index.system.js');
  if (repoints.length && existsSync(entry)) {
    let js = readFileSync(entry, 'utf8');
    let changed = false;
    for (const [from, to] of repoints) {
      if (js.includes(from)) { js = js.split(from).join(to); changed = true; }
    }
    if (changed) {
      writeFileSync(entry, js);
      console.log(`[postinstall] Applied repoints for ${id}: ${repoints.map(([f, t]) => `${f}->${t}`).join(', ')}`);
    }
  }
  console.log(`[postinstall] Served ${id} at /atlas/plugins/${id}`);
}

for (const { pkg, id, repoints } of PLUGINS) {
  stagePlugin(join(rootDir, 'node_modules', ...pkg.split('/'), 'dist'), id, repoints, pkg);
}
for (const { dir, id } of LOCAL_PLUGINS) {
  stagePlugin(join(rootDir, dir), id, [], dir);
}

console.log('[postinstall] Atlas3 plugin setup complete!');
