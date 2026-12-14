# Micro-frontends in the D2E portal

> Time in session: 14 minutes

This doc explains the base pattern of the portal: a React shell that loads plugin apps at runtime. The other docs link here and do not repeat it.

## 1. What it is

The portal (`plugins/ui/apps/portal`) is a **shell**. It draws the header and the menu, and it decides which page to show. Many pages are not part of the shell's bundle. They are separate apps, built on their own, and loaded by the browser when needed.

The portal uses [single-spa](https://single-spa.js.org) for this. A single-spa **app** is one JavaScript file (`lifecycles.js`) that exports three functions: `bootstrap`, `mount` and `unmount`. The shell calls `mount` and gives the app a `<div>` to draw in.

There are two kinds of menu entries:

- **App** (`"type": "app"`): a separate bundle, loaded with SystemJS and mounted by single-spa. Example: **ETL** (the `flow` app) in System Admin.
- **Legacy plugin** (no `type`): a React component inside the portal bundle, shown by a normal React Router route. Example: **Users**, **Jobs**, **Setup**. These are covered in [10-admin-portal.md](10-admin-portal.md).

Two portal sections host apps today: **System Admin** (`/systemadmin`) and **ETL** (`/etl`).

## 2. How it works end to end

```mermaid
sequenceDiagram
    participant B as Browser
    participant T as trex
    participant S as Portal shell (SystemAdmin / Etl)
    participant R as singleSpaRegistry
    participant A as Plugin app (lifecycles.js)
    B->>T: GET /d2e/portal/env.js
    T-->>B: window.ENV_DATA incl. REACT_APP_PLUGINS
    S->>S: loadPlugins(), split type "app" from legacy
    S->>R: registerSingleSpaApp({ id, basePath, url, customProps })
    R->>T: System.import(url) (preload)
    T-->>R: lifecycles.js from plugins/ui/resources/<app>
    R->>A: route matches basePath: bootstrap, mount(props)
    A->>A: render into div#single-spa-application:<appId>
    S->>R: updateCustomProps(appId, ...)
    R-->>A: window event "custom-props-changed"
```

1. **Manifest.** Every menu entry is declared in `plugins/ui/package.json` under `trex.ui.uiplugins` (lists `systemadmin`, `etl`, `setup`). trex merges these and puts them into `REACT_APP_PLUGINS` in `/d2e/portal/env.js`. `utils/loadPlugins.ts` parses it.
2. **Split.** `containers/systemadmin/SystemAdmin.tsx` and `containers/etl/Etl.tsx` split entries into apps (`type === "app"`) and legacy plugins.
3. **Pre-render.** The shell renders one `SystemAdminSingleSpaPluginRenderer` for **every** app, each inside a wrapper `<div>` with `display: block` (current route) or `display: none` (other routes).
4. **Register.** The renderer calls `registerSingleSpaApp` with an id like `system-admin-plugin--flow-lifecycles-js` (prefix plus `pluginPath` with every non-alphanumeric turned into `-`) and a base path like `/d2e/portal/systemadmin/etl`. 100 ms later it calls `startSingleSpa({ urlRerouteOnly: true })`.
5. **Load.** The app on the current route downloads at once. The others download one at a time when the browser is idle (`singleSpa/preloadScheduler.ts`).
6. **Mount.** When the URL matches the base path, single-spa calls `mount`. The app draws into `div#single-spa-application:<appId>`, which `SingleSpaAppContainer` renders. A loader covers the div until the status is `MOUNTED`.
7. **Props.** Mount props are a snapshot (`getToken`, `userId`, `system`, `data`). Later changes arrive only as the `custom-props-changed` window event.

## 3. Demo steps

About 5 minutes. Log in as a system admin.

1. Open **System Admin -> ETL**. Say: "this page is not in the portal bundle".
2. DevTools **Network**, filter `lifecycles`. Show `/flow/lifecycles.js`. In `plugins/ui/package.json` show the matching `trex.ui.routes` entry (`/flow` -> `/resources/flow`).
3. DevTools **Elements**. Find `div#single-spa-application:system-admin-plugin--flow-lifecycles-js`. Say: the shell owns this div, the app fills it.
4. Click **Users**. Show that the ETL wrapper is now `display: none`, but the app is still in the DOM. Say: "mounted" and "visible" are two different things.
5. Console, level **Verbose**, filter `[singleSpaRegistry]` and `[preloadScheduler]`. Reload and show the register, preload and load lines.
6. Show the override panel: run `localStorage.setItem("devtools", "true")`, reload, click the `{...}` button in the bottom right. Say: this is how you run your local build inside the real portal (section 5).

## 4. Code map

**Manifest**

| Path | What it does |
| --- | --- |
| `plugins/ui/package.json` (`trex.ui.uiplugins`) | Menu entries per section: `name`, `route`, `pluginPath`, `type`, `autoMount`, `visible`, `data` |
| `plugins/ui/package.json` (`trex.ui.routes`) | Maps URLs to built folders, for example `/flow` -> `/resources/flow` |
| `plugins/ui/apps/portal/src/utils/loadPlugins.ts` | Parses `REACT_APP_PLUGINS` from `env.js` |

**Shell side** (under `plugins/ui/apps/portal/src`)

| Path | What it does |
| --- | --- |
| `containers/systemadmin/SystemAdmin.tsx`, `containers/etl/Etl.tsx` | Split apps from legacy plugins, wrapper divs, import map |
| `plugins/core/SystemAdminSingleSpaPluginRenderer.tsx` | Builds the app id and props, registers, updates props, unloads |
| `singleSpa/singleSpaRegistry.ts` | `registerSingleSpaApp`, `updateCustomProps`, `unloadSingleSpaApp` |
| `singleSpa/SingleSpaAppContainer.tsx` | The target div and the loader overlay |
| `singleSpa/utils.ts` | Activity function (`activeWhen`), container id |
| `singleSpa/overrideUtils.ts` | `resolveModuleUrl`: applies import-map overrides |
| `singleSpa/preloadScheduler.ts` | Foreground and idle-time bundle preloads |
| `plugins/core/systemjsSetup.ts` | Shares the portal's React, React DOM, React Router and Emotion with plugins |
| `plugins/builtInPlugins.ts` | Legacy plugins that live in the portal bundle (`plugins/<Name>/module`) |

**App side**

| Path | What it does |
| --- | --- |
| `plugins/ui/apps/flow/src/lifecycles.tsx` | `singleSpaReact(...)` with `domElementGetter` and `errorBoundary` |
| `plugins/ui/apps/flow/vite.config.ts` | Builds one SystemJS file `lifecycles.js` into `plugins/ui/resources/flow` |
| `plugins/ui/apps/concept-sets/src/App.tsx` | Example `custom-props-changed` listener |
| `plugins/ui/apps/portal/IMPORT_MAP_OVERRIDES.md` | Override guide |

## 5. Run and debug locally

**Option A: override one app (fastest).** No portal build and no container restart.

1. Run the stack and open the portal (for example `https://localhost:41100/d2e/portal`; the port is the published `alp-caddy` port).
2. In `plugins/ui/apps/flow` run `bun run dev`. It serves `https://localhost:8083/lifecycles.js` (see `apps/flow/README.md`).
3. In the portal console run `localStorage.setItem("devtools", "true")` and reload.
4. Open **System Admin** or **ETL** so the import map is filled. In the `{...}` panel map `/flow/lifecycles.js` to `https://localhost:8083/lifecycles.js`. Reload.
5. The console prints `[Override] /flow/lifecycles.js -> ...`. No line means the module name did not match `pluginPath`.

**Option B: serve your production build.** Use it for portal changes, legacy plugins and a final check.

1. In `plugins/ui`: `bunx nx build flow --skip-nx-cache` (or `portal`). The project name is the `name` in the app's `package.json`.
2. In `docker-compose-local.yml`, uncomment the two `trex` volumes marked "For local ui development only" (`plugins/ui/package.json` and `plugins/ui/resources`).
3. Run `npm start` from the repo root. It recreates `trex` with the new mounts. A plain `docker restart` keeps the old mounts.

**When an app does not show**

| Symptom | Look at |
| --- | --- |
| Loader spins forever | Verbose console lines, then Network for `lifecycles.js` |
| `lifecycles.js` is 404 | `pluginPath` vs `trex.ui.routes`; was the app built into `resources/<app>`? |
| App renders below the page | `domElementGetter` did not use `props.containerId`, so single-spa-react made its own div |
| Mounted but blank | Wrapper is `display: none` (route mismatch), or the app root has no height |
| Old code still runs | A forgotten override in `localStorage`, nx cache, or browser cache |

## 6. Traps for new developers

- **Mount props do not update.** A change to `data` or `userId` after mount comes only as the `custom-props-changed` event. Listen for it and keep only events whose `appId` equals `props.appId`. Proof: `updateCustomProps` in `singleSpaRegistry.ts`, listener in `concept-sets/src/App.tsx`.
- **`data` changes shape after the first update.** On register, the renderer passes `data` nested (`customProps.data`). On update it spreads it flat (`...data`). Read both shapes. Proof: the two `useEffect` blocks in `SystemAdminSingleSpaPluginRenderer.tsx`.
- **All apps register at once.** The shell pre-renders every app, so all of them register and preload when you open any page. An `autoMount` app (Concepts) is mounted on every route, hidden by its wrapper. Proof: the `singleSpaApps.map` in `SystemAdmin.tsx`, `createActivityFunction` in `singleSpa/utils.ts`.
- **CSS is global.** Apps inject their CSS with `vite-plugin-css-injected-by-js`. It applies to the whole page, so scope your selectors. Proof: `plugins` in `apps/flow/vite.config.ts`.
- **`requiredRoles` is not checked by the portal.** It is in the manifest and the type, but no portal code reads it. Who sees a section is decided by the user's roles in `use-user.ts`; see [12-user-management-and-roles.md](12-user-management-and-roles.md). Proof: `grep requiredRoles plugins/ui/apps/portal/src`.
- **The override guide still says `/researcher`.** That route is gone. Open `/systemadmin` or `/etl` to fill the import map. Proof: `IMPORT_MAP_OVERRIDES.md`, `initializeImportMap` calls in `SystemAdmin.tsx` and `Etl.tsx`.
- **Overrides stick.** They live in `localStorage` and win on every load. Remove them when done. Proof: `resolveModuleUrl` in `overrideUtils.ts`.

## 7. Good first tasks

Suggestions only. These are not existing tickets.

1. Make `SystemAdminSingleSpaPluginRenderer` pass `data` in the same shape on register and on update, and adjust the apps that read it.
2. Update `IMPORT_MAP_OVERRIDES.md`: replace the `/researcher` steps with `/systemadmin`, and use `/flow/lifecycles.js` as the example.
3. Add a test for `generateAppId` and the base path in `SystemAdminSingleSpaPluginRenderer` (today `singleSpa/__tests__` only tests the preload scheduler).
4. Either enforce `requiredRoles` in the shell or remove it from the manifest and the types.

## Recipe: add a new micro-frontend page

1. Copy the closest app in `plugins/ui/apps` (`flow` shares the portal's React; `concept-sets` bundles its own). Rename the `name` in `package.json`.
2. Keep `src/lifecycles.tsx` with `singleSpaReact`, a `domElementGetter` that uses `props.containerId`, and an `errorBoundary`.
3. In `vite.config.ts`, build `lifecycles.js` as format `system` into `../../resources/<app>`, with a free dev port and `cors: true`.
4. In `plugins/ui/package.json`, add a `trex.ui.routes` entry for `/resources/<app>` and a `trex.ui.uiplugins` entry with `"type": "app"`, `route`, `pluginPath` and `visible`.
5. For a translated menu name, add a `nameI18nKey` to the portal translations. This needs a portal build; the app itself does not.
6. Build, mount (section 5, option B), and check the demo steps above. Use [09-ui-react.md](09-ui-react.md) for components.
