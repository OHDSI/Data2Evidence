# Prefect UI, flows and the Jobs tab

> Time in session: 10 minutes

This doc explains the base pattern that most D2E features use. Later docs link here and do not repeat it.

## 1. What it is

Prefect is the job engine of D2E. A **flow** is one Python function that does long work (data quality checks, cache creation, a study analysis). One execution of a flow is a **flow run**.
D2E never runs this work inside a web request. The UI asks a backend function to start a flow run, and Prefect runs it in a separate worker container.
The **Jobs** tab (System Admin) is the Prefect UI built into the D2E portal. Developers use it to see why a job failed.

## 2. How it works end to end

The base pattern: **UI -> `jobplugins` function -> Prefect deployment -> Python flow -> result in Supabase storage or a Prefect artifact.**

```mermaid
sequenceDiagram
    participant UI as Portal UI
    participant JP as jobplugins function
    participant PS as Prefect server (alp-dataflow-gen)
    participant W as Worker (alp-dataflow-gen-worker)
    UI->>JP: POST /jobplugins/... (user token)
    JP->>PS: find deployment by flow name + deployment name
    JP->>PS: create_flow_run (parameters)
    JP->>PS: POST flow run input "authtoken"
    JP-->>UI: flowRunId
    W->>PS: poll work pool, take the run
    W->>W: run-flow.sh -> Python flow
    W->>PS: logs, state, artifacts
    UI->>JP: poll state / read results
```

1. **UI.** The portal calls a `jobplugins` route. Most calls are in `plugins/ui/apps/portal/src/axios/dataflow.ts`. Example: `createDqdFlowRun` posts to `jobplugins/dqd/data-quality/flow-run`.
2. **Controller and service.** `plugins/functions/jobplugins/index.ts` mounts one controller per feature. The controller checks the input. The service builds the flow parameters.
3. **Find the deployment.** A **deployment** is Prefect's record of "this flow, with this command, in this work pool". `PrefectAPI.getDeployment` looks it up by two names from `src/const.ts`: `PrefectFlowName` and `PrefectDeploymentName`. Today both names are the same for all flows in this repo (for example `dqd_plugin` / `dqd_plugin`).
4. **Create the run.** `PrefectAPI.createFlowRun` posts to Prefect `/deployments/<id>/create_flow_run` with state `SCHEDULED`. It returns the flow run id.
5. **Send the user token (the "input auth token").** Flow parameters are visible in the Prefect UI, so the token is not sent as a parameter. `PrefectAPI.createInputAuthToken` posts it as a Prefect *flow run input* with the key `authtoken`. The flow waits for it with `get_auth_token_from_input` in `plugins/flows/_shared_flow_utils/api/PrefectAPI.py` (`AuthToken.receive(key_prefix="authtoken", timeout=300)`). The service deletes the input again after 5 minutes (`setTimeout` with `1000 * 60 * 5`).
6. **Worker runs it.** The worker container polls the work pool (default name `process-pool`, type `process`). For each run it starts the deployment's command, for example `/app/run-flow.sh d2e-flows`. `run-flow.sh` finds the flow group's Python environment (a pixi environment) and runs `prefect flow-run execute`. The worker runs at most 3 flow runs at once (`D2E_WORKER_FLOW_RUN_LIMIT`, default 3).
7. **Result.** The flow writes its result as a Prefect **artifact** (for example `create_markdown_artifact` with key `<flow_run_id>-dqd-output` in `plugins/flows/base/dqd_plugin/flow.py`) or as a file in Supabase storage (see `02-supabase-storage.md`). The backend reads artifacts with `PrefectAPI.getFlowRunsArtifacts` / `getFlowRunsArtifactsByFlowRunId`.

How a flow becomes a deployment: each flow group has a `package.json` with a `trex.flow.flows` list. The platform registers one Prefect deployment per entry automatically from `package.json`.

## 3. Demo steps

About 4 minutes. Start a job first so there is something to look at (for example a Data Quality run on the demo dataset).

1. Log in to the portal as a system admin. Open **System Admin -> Jobs**. Point at the four tabs: **Job Runs**, **Jobs**, **Blocks**, **Variables** (`plugins/ui/apps/jobs/src/components/Sidebar.vue`).
2. **Job Runs.** Show the list and the state colours. Open one run.
3. In the run, show **Logs** (the Python `print` and logger output), **Parameters** (the JSON that `jobplugins` sent) and **Artifacts** (the result). Say: "when a job fails, start here".
4. **Jobs** tab = Prefect deployments. Open `dqd_plugin`. Show that the deployment name is the flow name, and show the parameter schema. Say that this schema comes from `parameter_openapi_schema` in `plugins/flows/base/package.json`.
5. **Variables.** Show `service_routes` (the URLs that flows use to call D2E services). **Blocks.** Show that secrets are stored here, for example the `database-credentials` block. Do not open the values.
6. Open the native Prefect UI at `https://localhost:41120/d2e` (local stack only). Show that it is the same data, with more pages (work pools, flows). Say: this URL has no D2E login.
7. In the editor, open `plugins/functions/jobplugins/src/const.ts` and one service (for example `src/services/WhiteRabbitService.ts`). Show the three calls: `createFlowRun`, `createInputAuthToken`, delayed `deleteInputAuthToken`.

## 4. Code map

**Prefect server and worker**

| Path | What it does |
|---|---|
| `services/alp-dataflow-gen/Dockerfile`, `entrypoint.sh` | Prefect server image (`prefecthq/prefect:3.6.10`). nginx listens with TLS on 41120 and forwards to Prefect on 127.0.0.1:41121. |
| `services/alp-dataflow-gen-worker/Dockerfile` | Worker image. Has the flow groups from `plugins/flows/` built in ("baked"). |
| `services/alp-dataflow-gen-worker/run-flow.sh` | Command for each flow run. Picks the group's code and environment, then runs the flow. |
| `services/alp-dataflow-gen-worker/provision-envs.sh` | Installs the Python/R environment of a flow group. |
| `docker-compose.yml` | Services `alp-dataflow-gen` and `alp-dataflow-gen-worker`. The `trex` service has `PREFECT_API_URL`, `PREFECT_POOL`, `WORKPOOL_TYPE`, `DEFAULT_FLOW_COMMAND`. |
| `docker-compose-local.yml` | Publishes port `41120` and adds the `flows-dev` volume for local flow code. |

**Backend functions** (`plugins/functions/`)

| Path | What it does |
|---|---|
| `jobplugins/index.ts` | Mounts all controllers under `/jobplugins/...`. |
| `jobplugins/src/const.ts` | `PrefectDeploymentName` and `PrefectFlowName` enums. |
| `jobplugins/src/api/PrefectAPI.ts` | Client for the Prefect REST API: `getDeployment`, `createFlowRun`, `createInputAuthToken`, `deleteInputAuthToken`, `cancelFlowRun`, `getFlowRunState`, artifact readers, `getVariableValue`. |
| `jobplugins/src/controllers/PrefectController.ts` | Routes under `/jobplugins/prefect/...` (see `registerRoutes`). |
| `jobplugins/src/services/PrefectService.ts` | Starts the dataflow and Strategus runs. Strategus details are in `07-studies-sibyl-and-strategus-flow.md`. |
| `jobplugins/src/services/*Service.ts` | One service per feature (DQD, cache, White Rabbit, ...). All follow the same three calls. |
| `prefect/index.ts` | Reverse proxy. `/prefect/...` on the portal host goes to the Prefect server. The Jobs tab uses it. |
| `alp-dataflow-gen-init/src/seed.ts` | Runs at start. Creates Prefect variables, secret blocks, the `database-credentials` block, and updates the work pool template. |
| `alp-dataflow-gen-init/src/customWorkpool.ts` | The work pool job template (`customProcessWorkpool`). |
| `package.json` | Route scopes (`trex.functions.scopes`), roles, and env blocks for `jobplugins` and `alp-dataflow-gen-init`. |

**Flows** (`plugins/flows/`)

| Path | What it does |
|---|---|
| `<group>/package.json` | `trex.flow.flows`: one entry per flow with `name`, `entrypoint`, `command`, `parameter_openapi_schema`, `type`. Groups: `base`, `hades`, `data_transformation`, `data_management`, `cohort_discovery`, `i2b2`, `loyalty_score`, `search_embedding`, `eq5d5l_index_calculation`. |
| `<group>/<flow_name>/flow.py` | The flow. The function has the `@flow` decorator. |
| `<group>/pyproject.toml`, `pixi.lock` | Python environment of the group. |
| `_shared_flow_utils/` | Shared code: token handling (`api/PrefectAPI.py`), DB access (`dao/`), types. |
| `build/stage_package.sh` | Copies flow folders into the `flows/<flow_name>/` layout that the entrypoint expects. |

**UI** (`plugins/ui/`)

| Path | What it does |
|---|---|
| `apps/portal/src/plugins/SystemAdmin/Jobs/Jobs.tsx`, `JobsViewer/JobsViewer.tsx` | React wrapper. Loads the Vue app from `jobs/assets.json` and calls `window.mountJobs()`. |
| `apps/jobs/` | Vue app built on `@prefecthq/prefect-ui-library`. `src/main.ts` defines `mountJobs`. `src/views/` has one page per Prefect object. |
| `apps/jobs/src/compositions/useApiConfig.ts` | Sets the API base URL to `prefect/d2e/api` and adds the user token. |
| `apps/portal/src/axios/dataflow.ts` | Portal client for `jobplugins` routes. |
| `package.json` | Registers the "Jobs" page (`pluginPath: plugins/SystemAdmin/Jobs/module`, route `jobs`) and serves `/jobs` from `/resources/jobs`. |

## 5. Where the data is stored

- **Prefect database:** flow runs, logs, deployments, variables, blocks, artifacts and flow run inputs. It is in the platform Postgres (`PREFECT_API_DATABASE_CONNECTION_URL` in `docker-compose.yml`).
- **Prefect artifacts:** results of many flows (DQD, data characterization, White Rabbit). Read through the Prefect API.
- **Prefect variables:** non-secret config for flows, for example `service_routes`, `duckdb_data_folder`. The list is `VARIABLES` in `plugins/functions/alp-dataflow-gen-init/src/env.ts`.
- **Prefect blocks:** secrets for flows, for example `database-credentials`. The list is `SECRETS` in the same file.
- **Flow run input `authtoken`:** the user token, stored in Prefect for up to 5 minutes.
- **Postgres schema `jobplugins`:** D2E's own tables for dataflow and analysis canvases and their runs (`plugins/functions/jobplugins/src/entities/`).
- **Supabase storage:** files that flows read or write. See `02-supabase-storage.md`.

## 6. Run and debug locally

**Useful URLs**

- Jobs tab: portal -> System Admin -> Jobs. It calls `<portal host>/prefect/d2e/api/...` through the proxy function. The portal port is the published port of the `alp-caddy` service in `docker-compose.yml` (`CADDY_PORT` or `PORT`, default 443), so it can differ between machines.
- Native Prefect UI: `https://localhost:41120/d2e`. API: `https://localhost:41120/d2e/api`. Only when `docker-compose-local.yml` is used.

**When a job fails, look in this order**

1. Jobs tab -> Job Runs -> the run -> **Logs**. Most Python errors are here.
2. Same run -> **Parameters**. Check what `jobplugins` sent.
3. The run never starts (stays Scheduled or Pending): check the worker container (`alp-dataflow-gen-worker`). The work pool must exist and the worker must be online. In the native UI see Work Pools.
4. The route returns 500 before a run exists: check the `trex` container logs. `jobplugins` logs lines like `Error while getting prefect deployment`.
5. Flow fails with "Unable to find block document ...": seeding did not finish. Search the `trex` logs for `Prefect seeding:`.

Logs for all containers: `npm run logs` (root `package.json`).

**Reload after a change**

- **Function code** (`plugins/functions/jobplugins/...` or `plugins/functions/package.json`): restart the `trex` container. No image rebuild.
- **Flow code:** follow "Step 4: Test locally" in `docs/trex-plugin-integration.md`. Short version: run `bash ../build/stage_package.sh` in the group folder, copy the staged files to `/usr/src/flows-dev/<plugin-short-name>/` in the `trex` container, set `D2E_FLOWS_DEV_DIR=/var/lib/d2e-flows-dev`, and recreate `alp-dataflow-gen-worker`. `run-flow.sh` then prints `DEV OVERRIDE` in the run log.
- **Flow `package.json`** (new flow or new parameters): bind-mount it into `trex` as described in the same doc, then recreate `trex`.
- **Jobs Vue app alone:** `plugins/ui/apps/jobs/README.md` (`nx dev jobs`, then `https://localhost:5173`).

**Tests:** `deno task test` in `plugins/functions/jobplugins` (task in `deno.json`). Flow tests are `pytest` tests next to each flow, for example `plugins/flows/base/dqd_plugin/tests`.

**Send a token to a run by hand:** `plugins/functions/jobplugins/README.md` has two `curl` examples for `POST` and `DELETE /jobplugins/prefect/flow-run/:id/input-auth-token`. Use this when you start a run from the Prefect UI and the flow waits for a token.

## 7. Traps for new developers

- **Names are the link.** `jobplugins` finds a deployment only by the name pair in `src/const.ts`. If you rename a flow in `package.json`, every run fails with `Error while getting prefect deployment`. Proof: `PrefectAPI.getDeployment`.
- **Some enum names have no flow in this repo.** `DB_SVC`, `DATASET_ATTRIBUTE`, `FETCH_VERSION_INFO`, `COHORT_SURVIVAL`, `DATAMART`, `CREATE_FHIR_CACHE_FILE` in `const.ts` match no entry in any `plugins/flows/*/package.json`. Four of them are still used by services: `DB_SVC` and `DATASET_ATTRIBUTE` in `DbSvcService.ts`, `COHORT_SURVIVAL` in `CohortSurvivalService.ts`, `DATAMART` in `DataModelFlowService.ts`. A call to those code paths cannot find a deployment, unless the flow is registered from outside this repo (not confirmed). The other two have no user.
- **The token has a time window on both sides.** The flow waits 300 seconds for the `authtoken` input, then fails. The service deletes the input after 5 minutes. If a run waits in the queue longer than that (the worker is busy with 3 runs), the token is gone when the flow starts. Proof: `get_auth_token_from_input` and the `setTimeout` blocks in the services.
- **A run started from the Prefect UI ("Quick run") gets no token.** Flows that call D2E services wait for the input and then time out. Send the token by hand (section 6).
- **The delete-token code is copied.** The same `Promise.any` + `setTimeout` block is in `PrefectService.ts` (three times), `WhiteRabbitService.ts`, `DqdService.ts` and others. Change all of them or none.
- **The native UI on port 41120 has no D2E login.** Anyone who can reach the port can read and change everything. It is published only by `docker-compose-local.yml`. The `/prefect` proxy route is protected by scopes `prefect.read/post/update/delete`, which only the role `ALP_SYSTEM_ADMIN` has (`plugins/functions/package.json`).
- **The UI client has calls with no backend route.** In `plugins/ui/apps/portal/src/axios/dataflow.ts`: `job-history/flow-runs`, `prefect/flow/list`, `prefect/flow/metadata/list`, `prefect/flow-run/metadata`, `prefect/flow-run/deployment`, `prefect/flow/file-deployment`, `prefect/flow/git-deployment`, `prefect/flow/default-deployment`, `prefect/flow/<id>` (delete). Scope rules for most of them still exist in `plugins/functions/package.json`, but no controller in `plugins/functions/jobplugins` handles them. Some are still called, for example `useHistoryTableJobs` in `SystemAdmin/DQD/DQD.tsx` calls `job-history/flow-runs`.
- **`plugins/flows/README.md` is partly old.** It describes one Docker image per flow and "change the image in the deployment". The default is now the process pool with `run-flow.sh`. It also shows `http://localhost:41120`; the server now uses `https`. Use `docs/trex-plugin-integration.md` for the local loop.
- **Folder layout is different from the entrypoint.** Code is in `plugins/flows/base/dqd_plugin/`, but the entrypoint is `flows.dqd_plugin.flow.dqd_plugin`. `build/stage_package.sh` creates the `flows/` folder at package time.
- **`command` selects the environment.** Each flow entry has `"command": "/app/run-flow.sh <plugin-short-name>"`. If it is missing, the work pool default is used (`/app/run-flow.sh d2e-flows`, the `base` group). A flow of another group then runs in the wrong environment.
- **One Prefect variable is set only by hand.** `dc_direct_dialects_use_trex` is read in `jobplugins/src/services/dcTarget.ts` and is not seeded. It exists only if someone creates it in the Variables tab (`plugins/functions/jobplugins/README.md`).
- **Seeding overwrites.** Variables and blocks come from env values in `alp-dataflow-gen-init` at start. If you change a seeded variable in the UI, the next seeding run sets it back (`createPrefectVariable` in `alp-dataflow-gen-init/src/PrefectAPI.ts` updates a variable that already exists).
- **Cancel is changing (in progress, not merged yet).** In the working tree, `PrefectAPI.cancelFlowRun` sets state `CANCELLING` instead of `CANCELLED`, so the worker really stops the process. This also changes the existing route `POST /jobplugins/prefect/flow-run/:id/cancellation`.

## 8. Good first tasks

Suggestions only. These are not existing tickets.

1. Move the copied "delete input auth token after 5 minutes" block into one helper in `PrefectAPI.ts` and use it in all services.
2. Remove or repair the dead client calls in `axios/dataflow.ts` and the matching unused scope rules in `plugins/functions/package.json`.
3. Remove `PrefectDeploymentName` / `PrefectFlowName` entries that have no flow, after checking that no caller needs them.
4. Update `plugins/flows/README.md` to the process pool workflow, or replace it with a link to `docs/trex-plugin-integration.md`.
5. Do the `// TODO: Migrate to controller` in `plugins/functions/jobplugins/index.ts` (the `/jobplugins/exec...` routes still live in `index.ts`).

## Recipe: add or change a flow

Each step names the place to touch. Skip steps that do not apply (for a code-only change, only step 1 and a reload).

1. **Flow code.** `plugins/flows/<group>/<flow_name>/flow.py` with a `@flow` function, plus `types.py` for the options model. Use `_shared_flow_utils` for tokens and DB access. Add tests in `<flow_name>/tests`.
2. **Flow entry.** Add or update the entry in `plugins/flows/<group>/package.json` under `trex.flow.flows`: `name`, `entrypoint` (`flows.<flow_name>.flow.<function>`), `command` (`/app/run-flow.sh <plugin-short-name>`, same as the other entries in the group), `parameter_openapi_schema`, `type`. `plugins/flows/flowinit.py` can generate the entry (see `plugins/flows/README.md`). If parameters change, update `parameter_openapi_schema` too.
3. **Name enums.** Add the name to both `PrefectDeploymentName` and `PrefectFlowName` in `plugins/functions/jobplugins/src/const.ts`. The value must be equal to `name` in step 2.
4. **Service.** Add a method in `plugins/functions/jobplugins/src/services/<Feature>Service.ts`: build `parameters`, call `prefectApi.createFlowRun(runName, deploymentName, flowName, parameters)`. If the flow calls D2E services, also call `createInputAuthToken(flowRunId)` and schedule `deleteInputAuthToken`. Copy from `WhiteRabbitService.ts`.
5. **Controller.** Add the route in `src/controllers/<Feature>Controller.ts`. For a new controller, mount it in `plugins/functions/jobplugins/index.ts` with `app.use("/jobplugins/<feature>", ...)`. Add input checks in `src/middlewares/` if needed.
6. **Route scopes.** In `plugins/functions/package.json` add a rule under `trex.functions.scopes` (`path` regex, `scopes`, `httpMethods`) and add the scope to the right roles under `trex.functions.roles`. Without a specific rule the route falls under `^/jobplugins(.*)` with scope `jobplugins`.
7. **UI call.** Add a method in `plugins/ui/apps/portal/src/axios/dataflow.ts` (or the feature's own client) and call it from the feature UI. To show status, poll `GET /jobplugins/prefect/flow-run/:id/state` (`getFlowRunState`) or a feature route that reads the artifact.
8. **Check.** Restart `trex`, load the flow code (section 6), start the job from the UI, and open the run in the Jobs tab. Check Parameters, Logs and Artifacts.

In progress, not merged yet: the working tree adds `GET /jobplugins/prefect/jupyter-kernel/flow-run/:id/status` and `POST .../:id/cancellation` for Strategus runs started from a notebook, with new scopes `rD2E.jupyter.kernel.flowRun.read` and `rD2E.jupyter.kernel.flowRun.cancel`. It is a current example of steps 4 to 6. See `07-studies-sibyl-and-strategus-flow.md`.
