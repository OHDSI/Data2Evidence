# Management of dashboards

> Time in session: 8 minutes

## 1. What it is

A dashboard in D2E is a Shinylive app. Shinylive means: a Shiny app (Python or R) that is built to static files and then runs fully in the browser, with no Shiny server.
An admin writes the app code for one dataset, saves it, and builds it. A researcher then opens it from the "Dashboards" menu of that dataset.
There are two kinds: **dataset dashboards** (type `dashboard`) and **cohort dashboards** (type `cohort`, opened from a cohort in Patient Analytics).

## 2. How it works end to end

```mermaid
sequenceDiagram
    participant A as Admin (Manage dashboard dialog)
    participant P as portal function
    participant J as jobplugins function
    participant F as Flow shiny_live_plugin
    participant S as Bucket portal-datasets-graphs
    participant D as dataset function
    participant R as Researcher (Dashboards plugin)
    A->>P: PUT dataset/dashboard-code (+ dashboard-code-query)
    A->>J: POST jobplugins/shiny-live/flow-run
    J->>F: Prefect flow run
    F->>S: upload static files (through portal)
    R->>D: GET dataset/dashboard/list
    R->>D: GET dataset/shiny-live/<resourceId>/
    D->>S: read files, cache in /tmp
    D-->>R: static app in an iframe
```

1. **Open the dialog.** The dataset row menu has the action "Manage dashboard". It opens `ManageViewerDialog` with type `dashboard`. The same dialog is also used for the Strategus result viewer, which is not part of this topic.
2. **Templates.** The dialog calls `GET system-portal/git-dashboards`. The portal function clones a Git repo (env `GIT_DASHBOARDS_REPO_URL`, `GIT_DASHBOARDS_REPO_BRANCH`) and returns every `.R` file as `{ filename, content }`. Picking a template only copies its text into the editor.
3. **Save.** "Save" calls `PUT system-portal/dataset/dashboard-code` with `datasetId, code, type, name, language`. One row per `(dataset, type, name)` in table `dataset_code`.
4. **Saved queries.** Below the editor the admin can add named SQL queries. Each one is saved with `PUT system-portal/dataset/dashboard-code-query` (table `dataset_code_query`). Removed ones are deleted with `DELETE` on the same route. At run time the app posts to `/parquet-export` with `templateId` = the query name, plus `type` and `name`. The `parquet-export` function loads the SQL from the portal (`resolveTemplate`) and runs it. So the SQL stays on the server, not in the browser.
5. **Build.** "Build Shiny assets" calls `POST jobplugins/shiny-live/flow-run` with `datasetId, language, appCode, name, type`. `ShinyLiveService.createShinyLiveFlowRun` starts the Prefect deployment `shiny_live_plugin`. See `01-prefect-ui-and-jobs.md` for how a flow run is started.
6. **Flow.** `shiny_live_plugin` has three tasks: `create_shiny_live_folder` (writes `app.py` or `app.R` to a temp folder), `build_shiny_live_assets` (copies the helper files from `utils/`, then runs `shinylive export` for Python or `build_shiny_live.R` for R), `upload_shiny_live_folder`.
7. **Upload.** The output goes to the public bucket `portal-datasets-graphs` under `<datasetId>/dashboard/<datasetId>_<type>_<name>_<language>/`. See `02-supabase-storage.md` for the bucket.
8. **Open.** The researcher plugin `ShinyLive.tsx` calls `GET /d2e/gateway/api/dataset/dashboard/list?datasetId=...`. It shows a select box and loads `/d2e/gateway/api/dataset/shiny-live/<datasetId>_dashboard_<name>_<language>/` in an iframe.
9. **Serve.** The dataset function splits the resource id on `_`, downloads all files of that prefix to `/tmp/shinylive/<resourceId>` (`ShinyLiveService.getStaticFilesDir`), and serves them with `express.static`. It downloads again only when the bucket has a newer file than the local `index.html`.

### Cohort dashboards

Confirmed in the code. They use the same tables, the same flow and the same serving route. The differences:

| | Dataset dashboard | Cohort dashboard |
|---|---|---|
| `type` value | `dashboard` | `cohort` (the "Config type" select in the dialog) |
| Opened from | Portal menu "Dashboards" (`ShinyLive.tsx`) | Patient Analytics (`useDashboardFlow.ts`, `ShinyDashboardModal.vue`) and the `wizards` app |
| List call | `gateway/api/dataset/dashboard/list` (type is fixed to `dashboard`) | `system-portal/dataset/dashboard-codes?datasetId=...&type=cohort` |
| URL | `..._dashboard_<name>_<language>/` | `..._cohort_<dashboardType>_python/` (`buildShinyDashboardIframeUrl`) |
| Extra input | none | A wizard asks for filter values first. The name must be equal to a wizard definition `id` from `pa-config-svc/wizards/config` |
| Context sent to the app | cookie `authtoken` (`DashboardIframe.tsx`) | `postMessage` of type `AUTH_TOKEN` with token, `datasetId`, `cohortId`, `wizardConfig`, `mriquery` (`ShinyDashboardIframe.vue`) |

The app side of the `postMessage` handshake (`SHINYLIVE_READY` then `AUTH_TOKEN`) is in `plugins/flows/base/shiny_live_plugin/utils/d2e_bridge.py`.

## 3. Demo steps

1. Setup > "Feature flags". Point at the flag for "Dashboards" (`shinyLive`). It is off by default. Turn it on.
2. Admin dataset list. Open the row menu of a dataset, click "Manage dashboard". Point at: Config type, name, template select, Viewer type (R / Python), the code editor, the queries section.
3. Type a name without spaces and without `_`. Pick a template or paste a small Python Shiny app. Click "Save".
4. Click "Build Shiny assets". Point at the toast: it only says the build was triggered.
5. Open the Jobs tab (or the Prefect UI) and show the run named `<name>_<datasetId>_<language>_<type>`. Open the logs of `build_shiny_live_assets`.
6. Show the built files in bucket `portal-datasets-graphs`. There is no storage UI. Query the table `storage.objects` in Postgres and filter on names that start with `<datasetId>/dashboard/` (see `02-supabase-storage.md`, section 6).
7. Go to the researcher view of the same dataset, click "Dashboards", pick the dashboard. Open the browser network tab and point at the `dashboard/list` call and the `shiny-live/...` requests.

## 4. Code map

**UI (admin)**

| Path | What it does |
|---|---|
| `plugins/ui/apps/portal/src/plugins/SystemAdmin/StudyOverview/ManageViewerDialog/ManageViewerDialog.tsx` | The dialog. `handleSave`, `handleBuildAssets`. |
| `.../ManageViewerDialog/configStrategies.ts` | `dashboardCohortStrategy` (this topic) and `strategusStrategy`. |
| `.../ManageViewerDialog/hooks/useViewerData.ts`, `useQueryManagement.ts` | Load templates and saved codes; add, change, remove queries. |
| `plugins/ui/apps/portal/src/plugins/SystemAdmin/StudyOverview/useDataSourceController.ts` | `handleManageDashboard` opens the dialog. |
| `plugins/ui/apps/portal/src/axios/system-portal.ts` | `getDashboardTemplatesFromRepo`, `upsertDashboardCode`, `getDashboardCodes`, `upsertDatasetCodeQuery`, `deleteDatasetCodeQuery`. |
| `plugins/ui/apps/portal/src/axios/dataflow.ts` | `triggerShinyLiveAssetDeployment`. |

**UI (viewer)**

| Path | What it does |
|---|---|
| `plugins/ui/apps/portal/src/plugins/Researcher/ShinyLive/ShinyLive.tsx` | Dataset dashboards: list, select, iframe. |
| `plugins/ui/apps/portal/src/components/Dashboard/DashboardIframe.tsx` | Sets the `authtoken` cookie, checks the URL with `HEAD`, shows the iframe. |
| `plugins/ui/package.json` (search `"route": "shiny-live"`) | Plugin entry: `featureFlag: "shinyLive"`, `defaultEnabled: false`, role `RESEARCHER`. |
| `plugins/ui/apps/vue-mri-ui-lib/src/composables/useDashboardFlow.ts` | Cohort dashboards: `fetchDashboardCodes`, `handleDashboardSelected`. |
| `plugins/ui/apps/vue-mri-ui-lib/src/utils/shinyDashboardContext.ts` | Cohort iframe URL and `AUTH_TOKEN` message. A second copy is in `plugins/ui/apps/wizards/src/utils/`. |
| `plugins/ui/apps/vue-mri-ui-lib/src/components/ShinyViewer/` | Cohort dashboard modals and `ShinyDashboardIframe.vue`. |

**Backend functions**

| Path | What it does |
|---|---|
| `plugins/functions/portal/src/dataset/dataset.controller.ts` | Routes `dashboard-code`, `dashboard-codes`, `dashboard-code-query`. |
| `plugins/functions/portal/src/dataset/command/dataset-command.service.ts` | `updateDatasetDashboardCode`, `upsertDatasetCodeQuery`, `deleteDatasetCodeQuery`. |
| `plugins/functions/portal/src/git-dashboards/git-dashboard.service.ts` | `getDashboardTemplatesFromRepo`: reads the template repo. |
| `plugins/functions/jobplugins/index.ts` | Mounts `/jobplugins/shiny-live`. |
| `plugins/functions/jobplugins/src/controllers/ShinyLiveController.ts`, `src/services/ShinyLiveService.ts` | `POST /flow-run`, `GET /flow-run/:flowRunId`, `GET /flow-run/:flowRunId/poll`. |
| `plugins/functions/dataset/router.ts` | `GET /dashboard/list`, `use /shiny-live/:resourceId` (serve), `DELETE /shiny-live/:resourceId`. |
| `plugins/functions/dataset/services/shinylive.service.ts` | `getStaticFilesDir`, `getPublicUrl`, `deleteDatasetShinyLiveResources`. |
| `plugins/functions/parquet-export/index.ts` | `resolveTemplate`: loads a saved query by name and runs it. |

**Flow**

| Path | What it does |
|---|---|
| `plugins/flows/base/shiny_live_plugin/flow.py` | The flow and its three tasks. |
| `plugins/flows/base/shiny_live_plugin/build_shiny_live.R` | R build. `bundle_wasm_packages` downloads WebAssembly builds of the R packages from `repo.r-wasm.org`. |
| `plugins/flows/base/shiny_live_plugin/utils/` | Python helper files copied into every app (`d2e_bridge.py`, `api_utils.py`, ...). |
| `plugins/flows/_shared_flow_utils/api/PortalServerAPI.py` | `upload_graphs_folder`: posts to `supabase-storage/upload/folder`. |
| `plugins/flows/base/package.json` (search `shiny_live_plugin`) | Flow registration and parameter schema. |

**DB migrations and config**

| Path | What it does |
|---|---|
| `plugins/functions/portal-init/src/db/migrations/1761883677510-create-dataset-code-table.ts` and the three later `*dataset-code*` files | Tables `dataset_code`, `dataset_code_query`; columns `name`, `language`. |
| `plugins/functions/portal/src/dataset/entity/dataset-code.entity.ts`, `dataset-code-query.entity.ts` | The entities. |
| `plugins/functions/package.json` | Env defaults for `GIT_DASHBOARDS_REPO_*`, role scopes, route rules (search `dashboard` and `shiny-live`). |

## 5. Where the data is stored

- Table `dataset_code` (portal DB): the app source code. Unique on `(dataset_id, type, name)`. Column `language` is `python`, `r`, or empty for old rows.
- Table `dataset_code_query` (portal DB): saved SQL, keyed by `dataset_id, type, name, query_name`. Deleted with its `dataset_code` row.
- Bucket `portal-datasets-graphs` (public): built files under `<datasetId>/dashboard/<datasetId>_<type>_<name>_<language>/`.
- `/tmp/shinylive/<datasetId>_<type>_<name>_<language>/` inside the functions runtime: a local cache of the built files.
- `/tmp/shiny_live_app/<datasetId>/<uuid>/` inside the flow worker: build folder, removed at the end of the run.
- Browser: cookie `authtoken` (dataset dashboards). Cohort dashboards keep the token in JavaScript memory only.
- Feature flag `shinyLive`: stored by the portal feature service (`plugins/functions/portal/src/feature/feature.service.ts`).

## 6. Run and debug locally

**It does not build**

- The UI toast is not the build result. Find the flow run in the Jobs tab or the Prefect UI (see `01-prefect-ui-and-jobs.md`). The run name is `<name>_<datasetId>_<language>_<type>`.
- R build error "These packages aren't available for R dashboards": the app uses an R package with no WebAssembly build. The message comes from `bundle_wasm_packages`.
- The R build needs internet access from the flow worker to `repo.r-wasm.org`.
- `POST jobplugins/shiny-live/flow-run` returns 400: a body field is missing or `language` is not `python` / `r` (validators in `ShinyLiveController.ts`).
- Upload step fails: look at the `upload_shiny_live_folder` task log, then at the storage service (`02-supabase-storage.md`).

**It does not load**

- No "Dashboards" menu entry: the flag `shinyLive` is off, or the user does not have the `RESEARCHER` role.
- "No dashboards available for this dataset": no saved row of type `dashboard` with a language for this dataset. The list comes from `dataset_code`, not from the bucket.
- "Dashboard not found. The application may not have been created yet." (404): the code is saved but there are no built files under the expected prefix. Check the bucket path and the name and language in the URL.
- 400 "Invalid resource ID format": the URL does not have four parts when split on `_`.
- Old version is shown: the dataset function cache in `/tmp/shinylive/` is refreshed only when the bucket has a newer file. Check that the build really uploaded.
- App starts but shows no data: open the browser console. `d2e_bridge.py` logs lines that start with `[D2E]`. Then check the `/parquet-export` call and the saved query name.

**Commands found in the repo**

- `npm run logs` in the repo root (script in `package.json`).
- `deno task test` in `plugins/functions/jobplugins` (has `tests/shinylive-service.test.ts`) and in `plugins/functions/dataset` (has `tests/dataset-router.test.ts`).

For how to reload a flow after a code change, see `01-prefect-ui-and-jobs.md`.

## 7. Traps for new developers

- **Build does not save, and Save does not build.** `handleBuildAssets` sends the text in the editor. `handleSave` only writes the DB. A dashboard can be listed but not built, or built but not listed. (`ManageViewerDialog.tsx`)
- **`_` in a name breaks the URL.** The serving route does `resourceId.split("_")` and takes the first four parts. The dialog only rejects spaces (`validateName`). (`plugins/functions/dataset/router.ts`)
- **Template list shows only R files.** `R_FILE_FILTER` in `git-dashboard.service.ts` matches `.r` / `.R` only, also when the viewer type is Python.
- **Template branch default differs.** The code falls back to `develop`; `plugins/functions/package.json` sets the default `main`.
- **Cohort URL is always `_python`.** `buildShinyDashboardIframeUrl` has the language fixed. A cohort dashboard built in R is not found by this URL.
- **Cohort name must match a wizard id.** If not, the UI shows "Dashboard '<name>' is not mapped to a wizard definition." (`useDashboardFlow.ts`)
- **Only `RESEARCHER` has scope `gateway.dataset.shinylive.read`** in `plugins/functions/package.json`. An admin without that role can build but may not be able to open the app (not confirmed in a running stack).
- **Role `ALP_DASHBOARD_VIEWER` has an empty scope list** in `plugins/functions/package.json`. It gives no access to these routes.
- **No delete in the UI.** `DELETE /shiny-live/:resourceId` exists in the dataset function, but no UI code calls it. There is no route to delete a `dataset_code` row.
- **Legacy table `dataset_dashboard`.** Entity `dataset-dashboard.entity.ts` (`name`, `url`, `base_path`) and the portal routes `dataset/dashboards/list` and `dataset/dashboard/(.*)` still exist. `AddDataSourceDialog.tsx` always sends `dashboards: []`, and no UI caller of these routes was found. Shinylive dashboards do not use this table.
- **Two default languages.** `types.py` has default `python`; the schema in `plugins/flows/base/package.json` has default `r`. The UI always sends the language, so this shows only when the flow is started by hand.
- **The bucket is public.** Do not put data or secrets in the app code. Data must come at run time through `/parquet-export`.

## 8. Good first tasks

These are suggestions, not existing tickets.

1. Reject `_` in the dashboard name in `validateName`, or change the resource id format so the split is safe.
2. Let the template reader also return `.py` files, and filter the template list by viewer type.
3. Merge the two copies of `shinyDashboardContext.ts` (`vue-mri-ui-lib` and `wizards`) into one shared file.
4. Show the real build result in the dialog. The route `GET jobplugins/shiny-live/flow-run/:flowRunId/poll` exists already but the dialog does not call it.
5. `resolveTemplate` in `plugins/functions/parquet-export/index.ts` writes the auth token to the log (`console.log` with `token`). Remove the token from that log line.
