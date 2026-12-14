# The D2E admin portal (System Admin)

> Time in session: 12 minutes

This doc shows where the admin pages live, how the menu is built, and how to change one page. For how a page or app is loaded, see [11-portal-micro-frontends.md](11-portal-micro-frontends.md).

## 1. What it is

The admin portal is the part of the portal React app at `/d2e/portal/systemadmin`. Admins use it to manage users, register and operate data sources, watch jobs, and configure the platform.
It has five menu items: **Users**, **Data sources**, **Jobs**, **ETL** and **Setup**.
A second, smaller shell at `/etl` shows only the ETL editor, for people who only map data.
Both shells live in `plugins/ui/apps/portal`. The menu of each shell is a list in a manifest, not code.

Who gets in: a **system admin** or a **user admin** opens the admin portal (and ETL). An **ETL mapping contributor** opens only `/etl`. How roles are given and checked is in [12-user-management-and-roles.md](12-user-management-and-roles.md).

## 2. How it works end to end

```mermaid
flowchart LR
    L[Login] --> R{Roles from usermgmt}
    R -->|admin| SA["/systemadmin shell"]
    R -->|ETL only| E["/etl shell"]
    M[(plugins/ui/package.json<br/>trex.ui.uiplugins)] --> SA
    SA --> P[Page: built-in module<br/>or single-spa app]
    P --> F[trex function<br/>/usermgmt /system-portal /jobplugins ...]
    F --> S{Route scope check}
    S --> D[(Postgres)]
```

1. **Login.** After sign-in the portal reads the user's roles. `use-user.ts` turns them into `canAccessSystemAdminPortal` and `canAccessEtlPortal`.
2. **Routes.** `PrivateApp.tsx` registers `/systemadmin/*` only when `canAccessSystemAdminPortal` is true. Unknown or blocked paths go to `/no-access`.
3. **Landing.** `defaultRoute` in `PrivateApp.tsx` sends an admin to `/systemadmin`, an ETL-only user to `/etl`, and most other users to Atlas.
4. **Menu.** `SystemAdmin.tsx` reads the `systemadmin` list from the manifest. List order is menu order. The first visible entry (Users) is the landing page.
5. **Page.** An entry with a `pluginPath` like `plugins/SystemAdmin/UserOverview/module` is a built-in page. An entry with `type: "app"` (ETL) is a single-spa app loaded at runtime. See [11-portal-micro-frontends.md](11-portal-micro-frontends.md).
6. **Backend.** The page calls a trex function through a client in `apps/portal/src/axios`. trex checks the token against the route scopes in `plugins/functions/package.json`, whatever the UI shows.

## 3. Demo steps

About 5 minutes. Log in to the local stack as a system admin.

1. Open `https://localhost:41100/d2e/portal`. You land on **Users**. Point at the five menu items.
2. Open `plugins/ui/package.json` and find `trex.ui.uiplugins.systemadmin`. Say: "this list is the menu". Show the `setup` list next to it: these are the Setup cards.
3. **Data sources.** Open the row menu (three dots) of one source. Show the two groups: operations (run data quality, create cache, ...) and manage (permissions, metadata, ...).
4. Start **Run data quality**. Click the link in the notification. It opens the run in **Jobs** at `/systemadmin/jobs/runs/flow-run/<id>`. Jobs is covered in the Prefect doc.
5. **Setup.** Show the cards. Open **Feature flags** and turn on `aiConfigManagement`. Reload. The **AI configuration** card appears.
6. Open DevTools, Network tab. Do one action on the Users page. Show the call to `/usermgmt/api/...`. Say: "a 403 here is a scope problem, not a UI problem".

## 4. Code map

**Shell and routing** (`plugins/ui/apps/portal/src/`)

| Path | What it does |
|---|---|
| `apps/PrivateApp.tsx` | Top-level routes and `defaultRoute` (where a user lands). |
| `contexts/app-context/hooks/use-user.ts` | Turns roles into `canAccessSystemAdminPortal` and `canAccessEtlPortal`. |
| `containers/systemadmin/SystemAdmin.tsx` | The admin shell: header menu, feature flag filter, page routes. |
| `containers/etl/Etl.tsx` | The `/etl` shell. |
| `plugins/builtInPlugins.ts` | `moduleNames`: the built-in pages the shell can load. |

**Manifest**

| Path | What it does |
|---|---|
| `plugins/ui/package.json` (`trex.ui.uiplugins`) | Lists `systemadmin`, `setup` and `etl`: name, route, `pluginPath`, `visible`, `featureFlag`. |

**Pages** (`plugins/ui/apps/portal/src/plugins/`)

| Path | What it does |
|---|---|
| `SystemAdmin/UserOverview/` | Users page. |
| `SystemAdmin/StudyOverview/` | Data sources page. `DataSourcesPage/DataSourceRowMenu.tsx` has the row actions, one dialog folder per action. |
| `SystemAdmin/Jobs/` | Loads the Vue app from `plugins/ui/apps/jobs`. |
| `Setup/` | Setup cards, one folder each. `SetupOverview.tsx` hides cards by `visible` and `featureFlag`. |
| `boilerplates/SystemAdminPage/` | Starting point for a new admin page. |
| `plugins/ui/apps/flow/` | The ETL editor (single-spa app). |

**Backend** (`plugins/functions/`)

| Path | What it does |
|---|---|
| `package.json` (`trex.functions.api`) | URL prefix to function: `/usermgmt` -> `alp-usermgmt`, `/system-portal` -> `portal`, `/jobplugins` -> `jobplugins`, `/gateway/api/db` -> `alpdb`. |
| `package.json` (`trex.functions.scopes`) | Route scopes. Check here first when a page gets a 403. |
| `portal/src/feature/` | Stores feature flags. The portal reads them with `system/feature/list`. |

## 5. Where the data is stored

- **Menu and Setup cards:** not in a database. They are in `plugins/ui/package.json`, served to the browser by trex.
- **Users, roles, access requests:** Postgres schema `usermgmt` (function `alp-usermgmt`). See [12-user-management-and-roles.md](12-user-management-and-roles.md).
- **Data sources, metadata, releases, dashboards, feature flags, platform config:** Postgres schema `portal` (function `portal`, entities in `portal/src/*/entity/`).
- **Job runs:** the Prefect database. The admin portal only shows them.
- **UI text:** English keys in `contexts/app-context/states/translation-state.ts`, other languages in `public/translations/*.json`.

## 6. Run and debug locally

**The fast loop for admin pages**

1. Build the portal: `cd plugins/ui && bun nx build portal --skip-nx-cache`. Output goes to `plugins/ui/resources/portal`.
2. Mount that folder into trex. In `docker-compose-local.yml`, under `services.trex.volumes`, add:
   `- ./plugins/ui/resources/portal:/usr/src/bundled-plugins/d2e-ui/resources/portal`
3. Run `npm start` once, so trex is recreated with the new mount. `docker restart` does not apply new mounts.
4. After that, every change is: build, then reload the browser. No image rebuild.

Other changes:

- **Menu or Setup list** (`plugins/ui/package.json`): mount that file into `/usr/src/bundled-plugins/d2e-ui/package.json` the same way, then restart trex.
- **Backend function** (`plugins/functions/...`): already mounted. Restart trex.
- **ETL editor:** build `apps/flow` and mount `resources/flow` the same way.

**When a page is broken**

1. Blank page or "no access": check the user's roles, then the routes in `PrivateApp.tsx`.
2. Menu item missing: check `visible`, `featureFlag` and `moduleNames`.
3. Request fails with 403: check the scope rule for that path in `plugins/functions/package.json`.
4. Request fails with 500: read the trex container logs (`npm run logs`).

## 7. Traps for new developers

- **The commented mount lines point to the wrong place.** `docker-compose-local.yml` has commented lines that mount `plugins/ui/resources` into `/usr/src/plugins/d2e-ui`. trex reads `/usr/src/bundled-plugins` first, and the image already has `d2e-ui` there, so your build may not win. Mount under `bundled-plugins`. Proof: `PLUGINS_DEV_PATH` in `docker-compose-local.yml` and `services/trex/Dockerfile.v2`.
- **A new page needs two entries.** One in `moduleNames` in `builtInPlugins.ts` and one in the manifest. A name in `moduleNames` with no folder is skipped without an error. Proof: `modulePaths` in `builtInPlugins.ts` (`SystemAdmin/Athena`, `SystemAdmin/FlowOverview`, `Admin/Permissions`, `Admin/Configuration` have no folder).
- **Some pages are registered but not linked.** `SystemAdmin/DQD` and `SystemAdmin/StudyPage` are in `moduleNames` but not in the `systemadmin` list, so no menu item opens them. Proof: `plugins/ui/package.json`.
- **Old names in code.** The Data sources page is the folder `StudyOverview` with route `dataset-overview`. Search for "study", "dataset" and "data source".
- **Hiding a menu item is not security.** The APIs enforce their own scopes. A user admin can open every admin page, but the API decides what they can change. Proof: `canAccessSystemAdminPortal` in `use-user.ts` and `trex.functions.scopes`.
- **Single-spa apps stay mounted.** The shell renders every `type: "app"` entry and only hides it with `display: none`. The filter does not check `visible`, so the hidden **Concepts** entry is rendered too. Proof: `singleSpaApps` in `SystemAdmin.tsx`.
- **`plugins/ui/apps/portal/src/plugins/README.md` is old.** It talks about `yarn` and `.env.cs` files. Use this doc and the boilerplate instead.

## 8. Good first tasks

Suggestions only. These are not existing tickets.

1. Remove the four module names in `builtInPlugins.ts` that have no folder.
2. Decide what to do with `SystemAdmin/DQD` and `SystemAdmin/StudyPage`: link them from the menu or delete them.
3. Make `singleSpaApps` in `SystemAdmin.tsx` respect `visible`, so hidden apps are not loaded.
4. Fix the commented UI mount lines in `docker-compose-local.yml` to use `/usr/src/bundled-plugins/d2e-ui/...`.
5. Rewrite `plugins/ui/apps/portal/src/plugins/README.md` for the current setup (`bun`, manifest, boilerplate).

## Recipe: add an admin page

Paths in steps 1 and 2 are under `plugins/ui/apps/portal/src/`.

1. Copy `plugins/boilerplates/SystemAdminPage` to `plugins/SystemAdmin/<Name>` (with its `module.ts`).
2. Add `"SystemAdmin/<Name>"` to `moduleNames` in `plugins/builtInPlugins.ts`.
3. Add an entry to the `systemadmin` list (or `setup`, for a Setup card) in `plugins/ui/package.json`. Add a `featureFlag` if it should ship switched off.
4. Build the UI with ui-react ([09-ui-react.md](09-ui-react.md)). Add text keys to `translation-state.ts` and the files in `public/translations`.
5. Add the backend route and its scope rule in `plugins/functions/package.json`.
6. Build, restart trex (the manifest changed), and check the page in the browser.
