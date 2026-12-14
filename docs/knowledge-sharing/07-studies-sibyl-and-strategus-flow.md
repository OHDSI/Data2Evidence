# Studies: Sibyl (notebook and Strategus UI) and the Strategus Prefect flow

> Time in session: 18 minutes

## 1. What it is

**Strategus** is the OHDSI R framework that runs a whole study from one JSON file, the "analysis specification" (short: spec).
In D2E the **Studies** menu entry (feature name: **Sibyl**) gives a researcher two tools:

- a **Strategus UI**: a form builder that produces the spec JSON, and
- a **notebook**: Python, R and Markdown cells that run in the browser.

Separately, a **Prefect flow** called `strategus_plugin` runs Strategus on a dataset. The notebook can start it. The Strategus UI does not use it.

### Read this first: the UI code is in a git submodule

| Fact | Where to see it |
|---|---|
| Submodule path: `plugins/atlas/trex-notebook` | `.gitmodules` |
| It points to `https://github.com/OHDSI/trex-notebook.git` (a different repo, owned by OHDSI) | `.gitmodules` |
| D2E records one commit of that repo (the "pin"). Today the pin is `242febe` | `git ls-tree HEAD plugins/atlas/trex-notebook` |
| The same repo is checked out a second time at `plugins/ui/libs/react-notebook`, on an older commit, for the old portal notebook | `.gitmodules`, comment in `scripts/build-atlas.sh` |

What this means for you:

1. **Where to change code.** UI changes for Studies, Strategus UI and notebook are made in the `trex-notebook` repo, not in D2E. Work inside `plugins/atlas/trex-notebook`, on a branch of that repo, and open the pull request there.
2. **How the change reaches D2E.** After the change is merged in `trex-notebook`, a second pull request in D2E moves the pin to the new commit. Until then other developers do not get your change.
3. **How it is built.** `npm run build:atlas` (runs `scripts/build-atlas.sh`) builds four sub-plugins from the submodule source: `network`, `notebook-plugin`, `strategus`, `studies`. Each must produce `dist/index.system.js`. `plugins/atlas/package.json` takes them as `file:./trex-notebook/plugins/<name>` dependencies.
4. **How it is packed.** The script then builds `plugins/atlas`, runs `npm pack`, and puts the tarball in `services/trex/plugin-artifacts/`. `docker compose build trex` puts it in the image. Locally `docker-compose-local.yml` also mounts `./plugins/atlas` into the trex container.
5. **One exception.** `results-viewer` is not built from the submodule. It comes prebuilt as the npm package `@ohdsi/results-viewer` (version in `plugins/atlas/package.json`).
6. **Backend functions are not in the submodule path that D2E loads.** D2E loads its own copies from `plugins/sibyl_functions` (see section 4d).

## 2. How it works end to end

```mermaid
flowchart LR
  subgraph Browser["Browser (Atlas shell)"]
    ST[Studies shell] --> SU[Strategus UI]
    ST --> NB[Notebook<br/>Pyodide + WebR]
    ST --> RV[Results viewer]
  end
  SU -- GraphQL --> DB[(Postgres<br/>schema notebook)]
  NB -- GraphQL --> DB
  SU -- "Run: POST /hades-api/jobs" --> HA[hades-api function]
  HA --> RDIR[(run folder on<br/>hades-data volume)]
  NB -- "run_strategus_flow()" --> JP[jobplugins]
  JP --> PF[Prefect flow<br/>strategus_plugin]
  PF -- "zip, POST /strategus/results" --> SA[strategus-analysis function]
  SA --> BK[(bucket<br/>strategus-results-store)]
  ST -- "GET /strategus/results" --> SA
```

1. The user opens **Studies**. The Studies shell lists saved studies and notebooks from Postgres.
2. **New Study** opens the Strategus UI. **New Notebook** opens the notebook plugin. Both are separate plugins; the shell only navigates to them.
3. Both save through the platform GraphQL endpoint `/trex/graphql`. Before that the browser swaps its login token at `/trex-token` (one call, done by `api/authToken.ts` in each plugin).
4. In the notebook, the R function `run_strategus_flow()` calls `jobplugins`, which starts the Prefect flow `strategus_plugin`. See `01-prefect-ui-and-jobs.md` for how a flow run is started.
5. The flow runs Strategus in R, zips the result folder, and uploads it to the `strategus-analysis` function. That function stores the zip in a bucket and one row in a table. See `02-supabase-storage.md` for storage.
6. The **Results** tab in the Studies shell lists these zips, downloads one into the browser, and opens it in the results viewer.
7. The **Run** button in the Strategus UI takes a different road: it calls `hades-api` directly. No Prefect, no `jobplugins`.

### Ways to run a Strategus analysis

| # | Who starts it | Backend call | Where it executes | Where results go |
|---|---|---|---|---|
| 1 | Strategus UI, **Run** button (`RunAnalysisDialog.vue`) | `POST /hades-api/jobs` (`plugins/sibyl_functions/hades-api/index.ts`) | Inside the trex container, through the platform SQL function `hades_execute` | Folder `HADES_OUTPUT_BASE_DIR/<runId>` (`/data/hades/runs` in `docker-compose.yml`). Nothing is uploaded automatically |
| 2 | Notebook, R function `run_strategus_flow()` (`rD2E.R`) | `POST /jobplugins/prefect/jupyter-kernel/flow-run/strategus` | Prefect flow `strategus_plugin`, option `mode: "kernel"`. It runs in the flow worker with the command `/app/run-flow.sh hades-flow` (see `01-prefect-ui-and-jobs.md`) | Zip to `POST /strategus/results`, stored in bucket `strategus-results-store`, shown in the Results tab |
| 3 | Older portal analysis canvas (`plugins/ui/apps/analysis-ui`, `dataflow-slice.ts`) | `POST /jobplugins/prefect/analysis-run/:id` (`createAnalysisFlowRun`) | Same Prefect flow, no `mode`: the flow builds the spec from a node graph | Same upload as row 2. Not confirmed if this UI is still reachable from a menu |

## 3. Demo steps

1. Open Atlas, click **Studies** in the menu. Point at: the list mixes type `Notebook` and type `Strategus`.
2. Click **New Study**. Point at the study type picker (8 presets). Pick "Outcome Incidence".
3. In **Study Design**, add a cohort with the cohort picker. Point at: the list comes from `/WebAPI/cohortdefinition`.
4. Set one cohort to role Outcome. Point at the status icons in the sidebar turning green.
5. Click **Export** in the sidebar. Point at the validation list and the JSON preview. This JSON is the spec.
6. Click **Save**, then **Run**. Point at the three fields (CDM schema, R environment, run name). Say that this goes to `hades-api`, not to Prefect. Do not submit unless an R environment exists.
7. Back to Studies, click **New Notebook**. Wait for the R kernel to be ready.
8. In an R cell run `library(rD2E)` and then show `run_strategus_flow` and `create_options` (print the function). Explain that the dataset is passed with `create_options(source_token_study_code = ...)`.
9. Open the Prefect UI, deployment `strategus_plugin/strategus_plugin`. Show an old run and its artifacts.
10. Back to Studies, **Results** tab. Download one result and open it. Point at: the viewer runs in the browser.

## 4. Code map

Paths in 4a, 4b and 4c are inside the submodule: prefix them with `plugins/atlas/trex-notebook/`.

### 4a. Strategus UI (`plugins/strategus/src/`)

| Path | What it does |
|---|---|
| `main.ts` | single-spa entry. Takes the auth token from the Atlas shell and mounts `StrategusApp` |
| `StrategusApp.vue` | Picks the active panel. Reads `?study=<id>`, `?definition=<id>` or `?new=1` from the URL hash. Without one it sends the user back to Studies |
| `components/StrategusLayout.vue`, `SidebarNav.vue`, `SidebarItem.vue` | Page frame and left navigation with status icons. `handleBack` in `SidebarNav.vue` saves and leaves |
| `components/SidebarActions.vue` | The Save, Run, Submit and Delete buttons |
| `components/RunAnalysisDialog.vue` | The Run dialog. Calls `HadesClient.listEnvs()` and `execute()` |
| `components/SubmitToNetworkDialog.vue` | Publishes the spec to a study network. Hidden unless the network is configured |
| `components/StudyTypePicker.vue` + `services/StudyTypePresets.ts` | The 8 study type presets; each switches modules on or off |
| `components/CohortPicker.vue` | Picks cohorts from the host or from WebAPI, or takes pasted JSON |
| `views/DesignPanel.vue` | One page that holds `StudyPanel.vue` (design) and `ModulesPanel.vue` (modules) |
| `views/StudySetupPanel.vue`, `CohortsPanel.vue`, `ComparisonsPanel.vue`, `OutcomesPanel.vue`, `TimeAtRiskPanel.vue` | The five design sections |
| `views/modules/*.vue` | One settings panel per module: CohortDiagnostics, Characterization, CohortIncidence, CohortMethod, Sccs, Plp, PlpValidation, TreatmentPatterns, EvidenceSynthesis |
| `views/OverviewPanel.vue` | Summary cards and the **Import JSON** button |
| `views/ExportPanel.vue` | Validation list, JSON preview, Copy and Export JSON |
| `store/useStrategusStore.ts` | Pinia store with the whole editor state (cohorts, comparisons, outcomes, module settings) |
| `store/useStudiesStore.ts` | Load, save and soft-delete a study through GraphQL (`saveCurrent`, `openStudy`, `deleteCurrent`) |
| `store/validation.ts` | `useValidation()`: status per section and module, and `canExport` |
| `services/SpecSerializer.ts` | `serializeSpec()`: editor state to spec JSON |
| `services/SpecDeserializer.ts` | `deserializeSpec()`: spec JSON to editor state |
| `services/DefaultsFactory.ts`, `CovariateDefaults.ts`, `PlpModelDefaults.ts`, `mergeSettings.ts` | Default values, and the merge that keeps imported settings the UI does not show |
| `api/graphqlClient.ts`, `api/authToken.ts` | GraphQL client and token swap |
| `api/hadesClient.ts` | Client for `/hades-api` (jobs and envs) |
| `api/webapiClient.ts`, `api/networkClient.ts` | Cohort list from `/WebAPI`; network calls to `/network-api` |
| `../tests/` | Vitest tests and 14 spec fixtures for round-trip checks |

### 4b. Notebook (`plugins/notebook-plugin/src/` and `plugins/notebook/`)

| Path | What it does |
|---|---|
| `plugins/notebook/` | The notebook library `@trex/notebook`: the `Notebook` component, cells, and the base kernels in `src/kernels/pyodide` and `src/kernels/webr` |
| `plugins/notebook-plugin/src/main.ts`, `NotebookApp.vue` | single-spa entry. Reads `?open=<id>` or `?new=1` from the URL hash |
| `views/NotebookEditorView.vue` | The editor page: creates the kernels, loads and saves the notebook, import/export `.ipynb` |
| `views/NotebookListView.vue` | Old stand-alone list. `NotebookApp.vue` no longer shows it by default |
| `components/NotebookHeader.vue` | Header with all actions and the Saved chip |
| `components/CreateNotebookDialog.vue`, `NotebookDetailsDialog.vue`, `DeleteNotebookDialog.vue`, `DiscardChangesDialog.vue` | Dialogs |
| `components/SyncFromRemoteButton.vue` | Git sync button; shown but disabled (see `08-git-configuration.md`) |
| `store/useNotebooksStore.ts` | List, get, create, update, soft-delete, duplicate through GraphQL |
| `composables/useSavedBaseline.ts` | Decides if the notebook has unsaved edits |
| `api/graphqlClient.ts`, `api/authToken.ts` | GraphQL client and token swap. `getWebApiToken()` returns the original login token for rD2E |
| `api/notebookGit.ts` | Client for the git mirror and for notebook templates. `GIT_MIRROR_ENABLED = false` |
| `kernels/pyodideAssets.ts` | **Python kernel**: Pyodide (Python compiled to run in the browser). This file gives the CDN URL that matches the bundled version |
| `kernels/rD2EReadyWebRKernel.ts` | **R kernel**: WebR (R in the browser). Subclass that loads rD2E during `connect()` |
| `kernels/rD2EBootstrap.ts` | Builds the R code that defines the rD2E functions and makes `library(rD2E)` work. Keep `RD2E_FUNCTIONS` in sync with `rD2E.R` |
| `kernels/rD2E.R` | The R helper itself: `get_cohort_definition_set`, `create_cohort_definition`, `create_options`, `run_strategus_flow`, and (in progress) `get_strategus_flow_status`, `cancel_strategus_flow` |

How the kernels work: both run inside the browser tab. There is no kernel server. `NotebookEditorView.vue` creates `new PyodideKernel()` and `new RD2EReadyWebRKernel()` for each editor instance. The R kernel gets three environment values: `TREX__ENDPOINT_URL` (the page origin), `TREX__AUTHORIZATION_TOKEN` (the login token) and `TREX__DATASET_ID` (empty on purpose). rD2E reads them with `Sys.getenv()` and makes HTTP calls from R through JavaScript.

### 4c. Studies shell and shared pieces

| Path | What it does |
|---|---|
| `plugins/studies/src/StudiesApp.vue` | The shell: Overview, Network, Results, Configuration sections |
| `plugins/studies/src/views/LocalTab.vue` + `data/local.ts` | Overview list. Reads notebooks and studies with two GraphQL queries. Has the New Notebook and New Study buttons |
| `plugins/studies/src/views/ResultsTab.vue` | Result list: backend results plus results stored in this browser |
| `plugins/studies/src/api/resultsApi.ts` | Calls `GET /strategus/results` and `/strategus/results/:id/download` |
| `plugins/studies/src/data/results.ts` | Browser store shared with the results viewer (IndexedDB `results-viewer`) |
| `plugins/studies/src/components/PluginEmbed.vue` | Mounts another plugin (results viewer, network) inside the shell |
| `plugins/studies/src/config.ts` | `window.__studiesPluginConfig.networkEnabled` switch for the Network section |
| `plugins/network/` | Network study plugin. Inactive until `NETWORK_*` settings exist |
| `plugins/sibyl/` | A stand-alone host shell used by the upstream repo. D2E does not load it: it is not in `SUBPLUGINS` in `scripts/build-atlas.sh` |

In D2E (outside the submodule):

| Path | What it does |
|---|---|
| `plugins/atlas/plugins.standalone.json` | Registers the plugins. Only `studies-plugin` has a menu item ("Studies") |
| `plugins/atlas/token-keeper/login-guard.js` | `PLUGIN_GATES`: feature flag `sibyl` removes `studies-plugin` when off |
| `plugins/functions/portal/src/feature/feature.service.ts` | Defines flag `sibyl`, name "Sibyl (experimental)", default on |

### 4d. Backend functions (`plugins/sibyl_functions/`, package `@data2evidence/sibyl`)

| Path | What it does |
|---|---|
| `package.json` | Routes, scopes (`sibyl.hades`, `sibyl.network`, `sibyl.admin`, `sibyl.metadata.results`), roles and env values |
| `hades-api/index.ts`, `router.ts`, `hades.ts` | `/hades-api`: `GET/POST /jobs`, `GET/DELETE /jobs/:id`, `GET/POST /envs`, `DELETE /envs/:name`. Each call runs one platform SQL function (`hades_execute`, `hades_jobs`, `hades_status`, `hades_cancel`, `hades_envs`, `hades_setup_env`) |
| `metadata-api/index.ts`, `export.ts`, `crypto.ts` | `/metadata-api`: encrypt a CDM password, zip a hades run folder to storage (`/results/publish`), sign a download URL, export a result DB |
| `network-api/`, `network-init/` | Proxy to a central study network, and its DB migration |
| `trex-token/index.ts` | `POST /trex-token`: the token swap the browser needs before GraphQL |

These are D2E copies of `plugins/hades-api`, `plugins/metadata-api` and `plugins/network-api` in the submodule. A file diff shows that `index.ts` and `sql.ts` differ in all three. A fix in one place does not reach the other.

### 4e. Strategus Prefect flow and its jobplugins entry points

| Path | What it does |
|---|---|
| `plugins/flows/hades/package.json` | Registers flow `strategus_plugin` (entry `flows.strategus_plugin.flow.strategus_plugin`, command `/app/run-flow.sh hades-flow`). It also names the image `ghcr.io/ohdsi/d2e/flow-hades`; the default worker runs flows as processes and uses the command, not this image |
| `plugins/flows/hades/strategus_plugin/flow.py` | `strategus_plugin(json_graph, options)`: picks the mode. `runStrategus()` is the kernel mode |
| `plugins/flows/hades/strategus_plugin/nodes.py` | Node classes for the graph mode, `execute_r_strategus` (calls R `Strategus::execute`), `upload_results_to_api`, `upload_results_from_storage`, `drop_strategus_results_schema` |
| `plugins/flows/hades/strategus_plugin/result_naming.py` | `resolve_result_name()`: the name shown in the Results tab |
| `plugins/flows/_shared_flow_utils/api/StrategusResultsAPI.py` | Uploads the zip to `strategus/results` |
| `plugins/flows/_shared_flow_utils/api/StrategusResultsStorageAPI.py` | Older storage client, bucket `strategus-results` |
| `plugins/functions/jobplugins/src/controllers/PrefectController.ts` | Routes under `/jobplugins/prefect`: `/jupyter-kernel/flow-run/strategus`, `/analysis-run/:id`, `/flow-run/strategus/remove-results-schema/:id`, `/strategus-results/upload`, `/strategus-results/drop/:id/:datasetid` |
| `plugins/functions/jobplugins/src/services/PrefectService.ts` | `createAnalaysisRunByJupyterKernel` (spelled like this), `createAnalysisFlowRun`, `uploadResultsFromStorage`, `dropResultsFromStorage`, `removeAnalysisResultsSchema` |
| `plugins/functions/jobplugins/src/const.ts` | `ANALYSIS_DATA_FLOW = "strategus_plugin"` for flow and deployment name |
| `plugins/functions/strategus-analysis/index.ts` | Mounts `/strategus/analysis`, templates and `/strategus/results` |
| `plugins/functions/strategus-analysis/src/results/routes.ts`, `services.ts` | Upload, list, get, download and delete of result zips |
| `plugins/functions/strategus-analysis-init/src/db/migrations/` | Tables in schema `strategus` |

Flow modes (`options.mode`):

| Mode | What it does |
|---|---|
| `kernel` | Runs the spec in `json_graph.analysisSpecification` as it is. Needs `datasetId`; `jobplugins` adds `schemaName`, `databaseCode`, `cacheId` |
| `drop-results` | Drops the old result schema for a study |
| `upload-results-from-storage` | Loads a zip from bucket `strategus-results` into the old result database |
| (none) | Graph mode: builds the spec from analysis canvas nodes, then runs it |

Other kernel options, set by `create_options()` in `rD2E.R`: `uploadResults` (old database path, default false), `updateResultsSchema`, `tokenStudyCode`, `runTable1`, `analysisResultsName`.

**In progress, not merged yet:** status and cancel for kernel runs.
- `jobplugins`: uncommitted changes add `GET /jupyter-kernel/flow-run/:id/status` and `POST /jupyter-kernel/flow-run/:id/cancellation` (`getStrategusFlowRunStatus`, `cancelStrategusFlowRun`), two scopes in `plugins/functions/package.json`, and the untracked test `plugins/functions/jobplugins/tests/prefect-kernel-flow-run.test.ts`.
- Submodule: the checkout is 6 commits ahead of the pin. The newest three (`44d22c7`, `fc45bae`, `bce7e18`) add `get_strategus_flow_status()` and `cancel_strategus_flow()` to `rD2E.R`.
- With the pinned commit `242febe` these two R functions do not exist.

## 5. Where the data is stored

| What | Where |
|---|---|
| A study (name, description, spec) | Table `notebook.analysis_definition`, column `spec` (JSONB). Soft delete with `deleted_at` |
| A notebook | Table `notebook.document`, column `content` (JSONB). Owner in `created_by`; only the owner can change it (migration `V5__notebook_document_owner.sql`) |
| Other tables in the schema | `notebook.analysis_result`, `notebook.cdm_connection`. The three UI plugins do not read or write them |
| Migrations | `services/trex/migrations/notebook/migrations/V1` to `V5` |
| Result zip of a Prefect run | Bucket `strategus-results-store` (`STRATEGUS_RESULTS_BUCKET`) and table `strategus.results` |
| Spec saved for a run with a study code | Table `strategus.strategus_analysis` |
| Output of a Strategus UI run | Folder `/data/hades/runs/<runId>` on volume `hades-data`, with `spec.json` inside |
| R environments for Strategus UI runs | Folder `/data/hades/envs` (`HADES_ENVS_BASE_DIR`) |
| Results in the browser | IndexedDB `results-viewer`, store `results`; index in localStorage key `results-viewer:index` |
| Prefect artifacts | `strategus-analysis-specification` (graph mode), `strategus-results-upload-failure`, `strategus-analysis-error-logs` |

The browser reads and writes studies and notebooks only through GraphQL (`allNotebookAnalysisDefinitions`, `createNotebookAnalysisDefinition`, `updateNotebookAnalysisDefinitionByRowId`, and the same for `NotebookDocument`). The primary key is called `rowId` in GraphQL.

## 6. Run and debug locally

- Rebuild the UI after a change in the submodule: `npm run build:atlas`. It needs a GitHub token with `read:packages` (`GITHUB_TOKEN` or `gh auth token`).
- Tests in the submodule, per plugin folder: `npm test` in `plugins/strategus`, `plugins/studies`, `plugins/notebook-plugin`. The notebook plugin also has `npm run test:r` (needs R) and `npm run test:e2e`.
- Backend functions in `plugins/sibyl_functions` and `plugins/functions` are mounted into the trex container by `docker-compose-local.yml`.
- Logs: `npm run logs`.
- Useful URLs: `/atlas/#/plugins/studies-plugin/`, `/atlas/#/plugins/strategus-plugin/?new=1`, `/atlas/#/plugins/notebook-plugin/?new=1`, `/hades-api/envs`, `/strategus/results`.
- Flow runs and logs: see `01-prefect-ui-and-jobs.md`. Look for deployment `strategus_plugin/strategus_plugin`; kernel runs are named `jupyter-kernel-dataset-analysis`.

Common errors:

| Error | Likely reason |
|---|---|
| `hades-api ... failed: 503` | `HADES_ENVS_BASE_DIR` or `HADES_OUTPUT_BASE_DIR` is empty (`NOT_CONFIGURED` in `hades-api/index.ts`) |
| `metadata-api` answers 503 for every route | `METADATA_ENC_KEY` is empty. It has no value in `docker-compose.yml` or `docker-compose-local.yml`; not confirmed if a local env file sets it |
| `graphql 401` or empty lists in Studies | The token swap at `/trex-token` failed |
| R: "options must be provided" | Call `create_options()` and pass the result to `run_strategus_flow()` |
| Flow: "DatasetId is missing" | `TREX__DATASET_ID` is empty in this notebook. Pass `source_token_study_code` |
| R: `could not find function "get_strategus_flow_status"` | The submodule is on the pinned commit; that function is not merged yet |

## 7. Traps for new developers

1. **"Sibyl" is not one app.** It is a feature flag (`feature.service.ts`), a gate for `studies-plugin` (`login-guard.js`), the npm name of the backend functions (`plugins/sibyl_functions/package.json`), and an upstream shell that D2E does not load (`plugins/sibyl/README.md` in the submodule).
2. **Three ways to run, two backends.** See the table in section 2. A fix in the Prefect flow does not change what the Run button does.
3. **Three bucket names.** `strategus-results-store` (new results API, `strategus-analysis/src/env.ts`), `strategus-results` (old upload path, `PrefectService.ts` and `StrategusResultsStorageAPI.py`), `analysis-results` (`metadata-api/index.ts`).
4. **The submodule checkout can be ahead of the pin.** `git submodule status` shows a `+` when it is. Code you see locally may not be what CI builds.
5. **Two checkouts of the same repo.** `plugins/ui/libs/react-notebook` is the older one. `plugins/ui/apps/webr-notebook/src/kernels/rD2E.R` is a second copy of the R helper.
6. **Two token kinds.** GraphQL needs the swapped token; `/WebAPI`, `/hades-api` and `/network-api` need the original one (`hostAuthHeaders()` in `strategus/src/api/authToken.ts`).
7. **The R kernel token is set once.** `kernelConfigs` in `NotebookEditorView.vue` copies the token when the editor opens. Not confirmed in the running app what happens after the token expires.
8. **The notebook has no dataset picker.** `TREX__DATASET_ID: ''` in `NotebookEditorView.vue`.
9. **Git mirror is off in the client.** `GIT_MIRROR_ENABLED = false` in `api/notebookGit.ts`. Details: `08-git-configuration.md`.
10. **The design doc is out of date.** `docs/design/strategus-results-objects.md` says "not yet implemented" and that the flow is out of scope, but `flow.py` already uploads to the results API.
11. **Older UIs still exist.** `plugins/ui/apps/notebook-ui`, `webr-notebook` and `analysis-ui` are still registered in `plugins/ui/package.json`.

## 8. Good first tasks

These are suggestions from reading the code. They are not existing tickets.

1. Fix `tarDescription` in `views/OverviewPanel.vue` (see finding 12 below) and add a test.
2. Remove or use the `runTable1` option: `runStrategus()` in `flow.py` reads it and never uses it.
3. Fix the error text "Failed to start network analaysis flow run" in `PrefectController.ts`, and plan a rename of `createAnalaysisRunByJupyterKernel`.
4. Add a small test that compares `RD2E_FUNCTIONS` in `rD2EBootstrap.ts` with the functions defined in `rD2E.R`.
5. Update `docs/design/strategus-results-objects.md` so that its status matches the code.

## 9. Findings and limitations in the Strategus UI

All paths below are inside `plugins/atlas/trex-notebook/plugins/strategus/`. Each item was read from the code. "Not confirmed in the running app" means the code says it, but nobody clicked it for this doc.

### What Run does and does not do

| # | Finding | File |
|---|---|---|
| 1 | Run sends `{ spec, cdmSchema, envName, name }` to `POST /hades-api/jobs`. It does not call `jobplugins` and does not start the Prefect flow | `src/components/RunAnalysisDialog.vue`, `src/api/hadesClient.ts` |
| 2 | Run sends the spec from the editor state. It does not save first. The stored study and the executed spec can differ | `src/components/SidebarActions.vue` (`spec` computed, `runOpen`) |
| 3 | "CDM schema" is a free text field. There is no dataset picker and no check that the schema exists | `src/components/RunAnalysisDialog.vue` |
| 4 | The R environment list comes from `GET /hades-api/envs`. The UI cannot create an environment: `setupEnv()` exists in the client but no component calls it. With no environment the Run button stays disabled. Creating one needs scope `sibyl.admin` | `src/api/hadesClient.ts`, `plugins/sibyl_functions/package.json` |
| 5 | After Run the UI shows "Run started — track in Jobs". The job id is thrown away (`onRun` ignores it). No component calls `listJobs()`, `getJob()` or `cancel()`, and no "Jobs" plugin is registered in `plugins/atlas/plugins.standalone.json`. So there is no status, log or cancel for this run in the UI | `src/components/SidebarActions.vue`, `src/api/hadesClient.ts` |
| 6 | Results of a Run do not appear in the Results tab. That tab reads `/strategus/results` (the Prefect path) and the browser store only. Nothing in the three plugins calls `/metadata-api/results/publish` | `plugins/studies/src/views/ResultsTab.vue`, `plugins/studies/src/api/resultsApi.ts` |
| 7 | The run is not linked to the study. `RunRequest` has no study id | `src/api/types.ts` |
| 8 | The work schema is fixed on the server (`HADES_WORK_SCHEMA`, `_config.work` in compose). The UI cannot change it | `plugins/sibyl_functions/hades-api/index.ts`, `docker-compose.yml` |

### Modules and settings

| # | Finding | File |
|---|---|---|
| 9 | The builder knows 9 modules: CohortDiagnostics, Characterization, CohortIncidence, CohortMethod, SCCS, PLP, PLPValidation, TreatmentPatterns, EvidenceSynthesis. CohortGenerator is always added | `src/services/SpecSerializer.ts` (`SHORT_TO_LONG`, `serializeSpec`) |
| 10 | Any other module in an imported spec is dropped on export. Its raw settings are kept in `moduleRawSettings`, but `serializeSpec` only loops over the 9 known modules. The Prefect flow graph mode knows two more node types (`kaplan_meier_node`, `cohort_survival_module_node`) that the builder has no panel for | `src/services/SpecDeserializer.ts`, `src/services/SpecSerializer.ts`, `plugins/flows/hades/strategus_plugin/flow.py` |
| 11 | CohortGenerator settings are hard-coded to `{ generateStats: true }`. It is the only module that does not go through `finalizeModule`, so imported CohortGenerator settings are replaced | `src/services/SpecSerializer.ts` (`buildCohortGeneratorModule`) |
| 12 | `tarDescription` reads `store.timeAtRisk.label`, but `timeAtRisk` is an array. The Time-at-Risk card on the overview always says "Not configured" | `src/views/OverviewPanel.vue`, `src/store/useStrategusStore.ts` |
| 13 | The study type is not part of the spec. `studyType` is only in the editor store, so after save and reload the preset hint is gone | `src/store/useStrategusStore.ts`, `src/store/useStudiesStore.ts` (`saveCurrent`) |
| 14 | Presets list required roles `Treatment` and `NegativeControl`. The cohort role type has only Target, Comparator, Outcome, Indication. The roles are shown as text only and are not checked | `src/services/StudyTypePresets.ts`, `src/store/useStrategusStore.ts`, `src/views/OverviewPanel.vue` |
| 15 | The constant `ALL_OFF` has `CohortDiagnostics: true`. The name is misleading | `src/services/StudyTypePresets.ts` |
| 16 | Hard-coded defaults: gender concept ids `[8507, 8532]`, CohortDiagnostics time windows, `incremental: false`, outcome clean window 365 days | `src/services/SpecSerializer.ts`, `src/views/CohortsPanel.vue` (`syncOutcomeEntry`) |
| 17 | PLP Validation takes the model location as a typed path (`plpModelPath`). There is no file or model picker | `src/views/modules/PlpValidationPanel.vue`, `src/services/SpecSerializer.ts` |
| 18 | Cohort subject counts are always empty when cohorts come from WebAPI (`subjectCount: null`) | `src/components/CohortPicker.vue` |

### Validation gaps

| # | Finding | File |
|---|---|---|
| 19 | Validation only counts things. It checks that a name, cohorts, outcomes and a time-at-risk label exist. It does not check the cohort JSON, the dates, or the module settings values | `src/store/validation.ts` |
| 20 | An outcome and a time-at-risk window are always required, also when only CohortDiagnostics or TreatmentPatterns is on. The "Treatment Utilization" preset enables no module that needs an outcome, but Run and Export JSON stay disabled until one is added. Not confirmed in the running app | `src/store/validation.ts` (`outcomesStatus`, `tarStatus`, `canExport`) |
| 21 | CohortDiagnostics is always "valid" when enabled | `src/store/validation.ts` (`cohortDiagnosticsStatus`) |
| 22 | Save is not blocked by validation. An incomplete study can be saved; an empty name becomes "Untitled study" | `src/components/SidebarActions.vue`, `src/store/useStudiesStore.ts` |
| 23 | "Copy JSON" is never disabled, "Export JSON" is. A user can copy an invalid spec | `src/views/ExportPanel.vue` |
| 24 | The same cohort can be added twice. `onCohortSelected` pushes without checking the id | `src/views/CohortsPanel.vue` |
| 25 | The validation list on the Export page shows the five design sections only, not the modules. `canExport` checks both, so the page can say "Issues found" with every listed row green. Not confirmed in the running app | `src/views/ExportPanel.vue` |

### Saving and error handling

| # | Finding | File |
|---|---|---|
| 26 | No unsaved-changes state. The label is "Saved" whenever the study has a row id, also after edits. The notebook plugin has real tracking (`useSavedBaseline.ts`); the Strategus UI does not | `src/components/SidebarActions.vue` (`savedState`) |
| 27 | Back saves without asking. If that save fails, the error goes to `console.error` only and the editor closes | `src/components/SidebarNav.vue` (`handleBack`) |
| 28 | If a study cannot be loaded from a link, the error goes to `console.error` and the user sees an empty editor with no message. `openStudy` also returns silently when the row is not found | `src/StrategusApp.vue`, `src/store/useStudiesStore.ts` |
| 29 | The cohort picker hides load errors. If the host and WebAPI both fail, the list is empty with no reason shown; only pasted JSON is left | `src/components/CohortPicker.vue` |
| 30 | Import errors show one fixed text ("invalid JSON or unrecognized format"); the real reason is lost | `src/views/OverviewPanel.vue` (`handleFileImport`) |
| 31 | "Import JSON" is only on the Overview panel. The sidebar has no Overview link; the panel is shown only after a spec was loaded. For a brand new study the button cannot be reached. Not confirmed in the running app | `src/views/OverviewPanel.vue`, `src/components/SidebarNav.vue`, `src/services/SpecDeserializer.ts` (last line of `deserializeSpec`) |
| 32 | API errors show only a status code, for example `hades-api /jobs failed: 500`. The `detail` text that `hades-api` returns is not read | `src/api/hadesClient.ts`, `plugins/sibyl_functions/hades-api/index.ts` |
| 33 | The token swap fails silently (`exchangeToken` returns null). The next GraphQL call then fails with a plain `graphql 401` | `src/api/authToken.ts`, `src/api/graphqlClient.ts` |
| 34 | The Submit to network button never shows today. A comment says the coordinator check "reports false in every real deployment" | `src/api/networkClient.ts` (`isCoordinatorConfigured`), `src/components/SidebarActions.vue` |
| 35 | No `TODO` or `FIXME` comments exist in `src/`. Known gaps are written as normal comments (for example item 34) | search in `src/` |

### Differences from the notebook path

| Topic | Strategus UI Run | Notebook `run_strategus_flow()` |
|---|---|---|
| Backend | `hades-api` in `plugins/sibyl_functions` | `jobplugins` then Prefect flow |
| Target data | Typed CDM schema name | Dataset id or study token, resolved by `jobplugins` |
| R packages | A named environment under `HADES_ENVS_BASE_DIR` | Fixed in the `hades-flow` environment of the flow worker |
| Status and cancel | None in the UI | Prefect UI today; R helpers in progress, not merged yet |
| Results | Folder on a volume | Zip in bucket, listed in the Results tab |
| Permission | Scope `sibyl.hades` | Scopes `rD2E.jupyter.kernel.flowRun.add` and `portal.dataset.read` |

### Tests

| # | Finding | File |
|---|---|---|
| 36 | Serializer and deserializer are well covered: round-trip tests over 14 fixtures, and a guard that no option is dropped | `tests/round-trip.spec.ts`, `tests/fidelity-guard.spec.ts`, `tests/serializer.spec.ts`, `tests/deserializer.spec.ts` |
| 37 | Only one component has a test (`RunAnalysisDialog`). No test for any view in `src/views/`, for `SidebarActions.vue`, `SidebarNav.vue`, `CohortPicker.vue` or `SubmitToNetworkDialog.vue` | `tests/RunAnalysisDialog.spec.ts` |
| 38 | Validation tests cover 10 cases. No test for `outcomesStatus`, `tarStatus`, or the PLP, SCCS, TreatmentPatterns and EvidenceSynthesis rules | `tests/store.spec.ts` |
| 39 | No end-to-end test. `plugins/notebook-plugin` and `plugins/network` have a Playwright config; `plugins/strategus` has none | `plugins/strategus/package.json` |
| 40 | No test covers Run against a real backend. `hadesClient` is mocked in the dialog test | `tests/RunAnalysisDialog.spec.ts` |
