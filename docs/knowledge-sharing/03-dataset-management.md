# Dataset management

> Time in session: 14 minutes

## 1. What it is

A **dataset** in D2E is one row in the portal database that points to a schema in a registered database.
The row holds the database code, the CDM schema, the vocabulary schema, the results schema, the data model and a type.
An admin creates and manages datasets on the page **System Admin -> Data sources**.
Researchers only see datasets they have a role for.

Dataset types (column `dataset.type`, UI list in `plugins/ui/apps/portal/src/types/study.ts`):

| Type | Meaning | Can be created today? |
|---|---|---|
| `webapi` | OMOP dataset that is also registered as a source in OHDSI WebAPI. The normal type for new Postgres datasets and new OMOP HANA datasets. | Yes |
| `hana__omop` | Older OMOP dataset on HANA. Can be converted with "Convert to WebAPI". | Only through the API, not from the dialog (see `isWebApiManagedDataset`) |
| `hana__non_omop` | HANA dataset that is not OMOP. | Yes (HANA database, type "Other datamodel") |
| `fhir` | Dataset backed by the FHIR server. Only offered when the FHIR feature flag is on. | Yes |
| `source` | Old "parent" row. Its data was read through a child cache dataset. | No. Convert it. |
| `omop`, `non_omop`, `study` | Old child "cache" / data mart rows of a `source` row. | No. The gateway returns 400. |
| `strategus_analysis`, `i2b2` | Rows for Strategus studies (doc 07) and old i2b2 data. | Not from this dialog |

The create dialog does not show these type names. The admin picks a schema option (new schema, existing schema, FHIR) and a database. For a HANA database the admin also picks "OMOP" or "Other datamodel". The code then decides the type.

## 2. How it works end to end

Three backend functions are involved. Learn these names first:

- **gateway `dataset` function** (`/gateway/api/dataset`): a thin coordinator. Used for create and for data mart copy.
- **portal function** (`/system-portal/dataset`): owns the tables. Used for everything else.
- **jobplugins function** (`/jobplugins/...`): starts Prefect flow runs. See `01-prefect-ui-and-jobs.md`.

```mermaid
sequenceDiagram
    participant UI as Portal UI (AddDataSourceDialog)
    participant GW as gateway dataset function
    participant P as portal function
    participant W as OHDSI WebAPI
    participant J as jobplugins
    participant F as Prefect flows
    UI->>GW: POST /gateway/api/dataset
    GW->>P: POST /system-portal/dataset
    P->>P: insert dataset, detail, tags, attributes
    P->>W: create or update source (key = dataset id)
    P->>J: POST /jobplugins/cachedb/create-file
    J->>F: create_cachedb_file_plugin
    GW->>J: POST /jobplugins/datamodel/create_datamodel_run (only for a new schema)
    J->>F: omop_cdm_plugin (or the plugin of the data model)
    GW-->>UI: { id, flowRunId }
```

Walk-through of **create**:

1. `AddDataSourceDialog.tsx` builds the input and calls `api.gateway.createDataset` -> `POST /gateway/api/dataset`.
2. `plugins/functions/dataset/router.ts` checks the token dataset code (letters, digits, `_`, max 80, not used yet). It rejects old cache types. For FHIR it first creates the FHIR dataset.
3. It calls the portal: `POST /system-portal/dataset` -> `DatasetCommandService.createDataset`.
4. The portal inserts the rows in one transaction, then asks the platform to attach the cache file and source database (`TrexApiService.attach`), then calls `syncDatasetToWebApi`.
5. `WebApiSourceService.syncSourceForDataset` creates or updates the WebAPI source. Then it starts the cache build flow and does **not** wait for it.
6. The portal also creates a role for the dataset in the identity provider (`UserMgmtService.ensureDatasetRole`). A failure here is only logged.
7. Back in the gateway: if the schema option is "create new schema", it starts the data model flow with `flow_action_type: "create_datamodel"`.
8. The dialog shows the flow run id. The admin can follow it in the Jobs tab.

The other life cycle steps are shorter. Each one is a row in section 9.

- **Update** ("Edit data source"): `PUT /system-portal/dataset` -> `updateDatasetDetailMetadata`. If a schema name changed, it also re-syncs the WebAPI source.
- **Delete**: `DELETE /system-portal/dataset?datasetId=` -> `offboardDataset`. Child rows in other tables go away by `ON DELETE CASCADE`. The WebAPI source and the dataset role are removed in the background. The database schema and the cache file are **not** dropped by this code.
- **Releases**: a release is a name and a date for a dataset (`dataset_release`). DQD and DC runs can carry a `releaseId`. Route: `POST /system-portal/dataset/release` -> `createRelease`.
- **Snapshots / data marts**: `POST /gateway/api/dataset/snapshot` -> portal `createDatasetSnapshot` -> cache flow. The gateway now refuses this for `source` datasets.
- **Metadata**: tags and attributes are saved with the same `PUT /system-portal/dataset`. The list of allowed tags and attributes is in `system-portal/dataset/metadata-config/...`. Flows also write attributes such as `schema_version` with `PUT /system-portal/dataset/attribute`.
- **Permissions**: the dialog calls the user management function, not the portal.
- **Cache**: a DuckDB file with a copy of the schema, used for fast reads. One file per dataset, named after `dataset.cache_id`. HANA datasets have no cache.
- **WebAPI source**: created on dataset create, on "Convert to WebAPI", and on an update that changes a schema name. Repair route: `POST /system-portal/dataset/:id/sync-webapi-source`.
- **DQD and DC**: Data Quality Dashboard and data characterization (Achilles). Both go UI -> jobplugins -> flow.
- **Schema create and update**: create runs inside dataset create (step 7). Update goes through `PUT /gateway/api/db/schema`.

Dashboards per dataset are in `04-dashboards.md`.

## 3. Demo steps

1. Open **System Admin -> Data sources**. Point at the two tabs ("OMOP data source", "FHIR data source") and at the "Type" column.
2. Open the three-dot menu of a `webapi` row. Point out the two groups: run actions on top, manage actions below, delete in red. Say that the list comes from `ActionSelectorMap` in `constant.ts`.
3. Click **Add data source**. Choose "existing schema", a Postgres database, a schema, an OMOP data model. Do not submit yet. Open the browser network tab.
4. Submit. Show `POST /gateway/api/dataset` and the response with `id` (and `flowRunId` only for a new schema).
5. Open the Jobs tab (doc 01). Show the `create_cachedb_file_plugin` run that the portal started.
6. Back on the page, open **Refresh cache** on the new row. Show `POST /system-portal/dataset/<id>/refresh-cache`. Then call `GET /system-portal/dataset/<id>/cache-status` in the network tab or with the browser and show `ready`.
7. Open **Edit data source**. Add a tag. Show `PUT /system-portal/dataset`.
8. Open **Run data quality**. Show `POST /jobplugins/dqd/data-quality/flow-run`. Do not wait for the run.
9. Open **Update permissions**. Show that the calls go to `usermgmt/api/...`.
10. Open **Delete data source** on the test dataset. Show `DELETE /system-portal/dataset`.

If time is short, skip steps 8 and 9.

## 4. Code map

UI (all under `plugins/ui/apps/portal/src/`):

| Path | What it does |
|---|---|
| `plugins/SystemAdmin/StudyOverview/DataSourcesPage/DataSourcesPage.tsx` | The page: tabs, table, search, "Add data source", "Update metadata" button |
| `plugins/SystemAdmin/StudyOverview/DataSourcesPage/DataSourceRowMenu.tsx` | The row menu. `isDisabled` holds the rules for grey items |
| `plugins/SystemAdmin/StudyOverview/useDataSourceController.ts` | One hook with all state: which dialog is open, active dataset, `fetchDatamodelUpdates` |
| `plugins/SystemAdmin/StudyOverview/DataSourceDialogs.tsx` | Renders every dialog |
| `plugins/SystemAdmin/StudyOverview/AddDataSourceDialog/datasetType.ts` | `isWebApiManagedDataset`, `filterCreatableDataModels` |
| `constant.ts` | `ActionSelectorMap`: which menu actions each dataset type gets |
| `axios/gateway.ts`, `axios/system-portal.ts`, `axios/dataflow.ts`, `axios/user-mgmt.ts` | HTTP clients. `dataflow.ts` is the client for jobplugins |

Backend functions (under `plugins/functions/`):

| Path | What it does |
|---|---|
| `package.json` | Maps URL prefixes to functions: `/gateway/api/dataset` -> `/dataset`, `/system-portal` -> `/portal`, `/gateway/api/db` -> `/alpdb`, `/jobplugins` -> `/jobplugins`, `/usermgmt` -> `/alp-usermgmt` |
| `dataset/router.ts` | `DatasetRouter`: `POST /` (create), `POST /snapshot`, plus read routes |
| `dataset/api/PortalAPI.ts`, `dataset/api/JobpluginsAPI.ts` | Calls from the gateway function to portal and jobplugins |
| `portal/src/dataset/dataset.controller.ts` | All `system-portal/dataset` routes |
| `portal/src/dataset/command/dataset-command.service.ts` | `DatasetCommandService`: every write |
| `portal/src/dataset/query/dataset-query.service.ts` | Every read |
| `portal/src/dataset/entity/dataset.entity.ts` | `Dataset` entity, `resolveCacheId`, `ownsWebApiSource`, `sanitizeIdForCacheId` |
| `portal/src/dataset/metadata-config/`, `portal/src/dataset/resource/` | Tag and attribute config; files attached to a dataset |
| `portal/src/webapi/webapi-source.service.ts` | `WebApiSourceService`: source sync, cache start, cache status |
| `portal/src/webapi/webapi-source.api.ts`, `portal/src/webapi/jobplugins.api.ts` | HTTP calls to WebAPI and to jobplugins |
| `jobplugins/index.ts` | Mounts every jobplugins controller on its URL |
| `jobplugins/src/controllers/CachedbController.ts`, `services/CachedbService.ts` | Start the cache flow. `utils/cacheWriteTarget.ts` picks the cache file name |
| `jobplugins/src/controllers/DqdController.ts`, `services/DqdService.ts` | DQD runs and results |
| `jobplugins/src/controllers/DataCharacterizationController.ts`, `services/DataCharacterizationService.ts` | DC runs and results |
| `jobplugins/src/utils/datasetPrerequisites.ts` | Check before DQD and DC that the needed tables exist |
| `jobplugins/src/controllers/DataModelFlowController.ts`, `services/DataModelFlowService.ts` | Data model list, create/update schema run, version info run |
| `alpdb/DBRouter.ts` | `PUT /schema`: starts the update schema flow |
| `alp-usermgmt/src/routes/UserGroupRouter.ts` | `/register-study-roles`, `/withdraw-study-roles` |

Flows (under `plugins/flows/`):

| Path | What it does |
|---|---|
| `base/create_cachedb_file_plugin/flow.py` | Builds the DuckDB cache file |
| `base/omop_cdm_plugin/flow.py` | Creates or updates an OMOP schema; reads version info |
| `data_management/data_management_plugin/flow.py` | Same actions for custom data models |
| `base/hana_load_plugin/flow.py` | Create and version info for HANA |
| `base/dqd_plugin/flow.py`, `base/data_characterization_plugin/flow.py` | DQD and DC (R code in the same folders) |
| `_shared_flow_utils/api/PortalServerAPI.py` | How flows write dataset attributes back |

DB migrations: `plugins/functions/portal-init/src/db/migrations/`. Start with `1676872851977-create-dataset-tables.ts` and `1778417559068-add-dataset-cache-id.ts`.

Existing docs: `docs/website/docs/2-admin_guide/1-datasets/`, `plugins/functions/jobplugins/README.md`, `plugins/functions/portal/src/common/data-source/README.md`.

## 5. Where the data is stored

- Postgres schema `portal`, table `dataset`: one row per dataset (type, dialect, `database_code`, `cache_id`, schema names, `token_dataset_code`, `source_dataset_id`).
- Table `dataset_detail`: name, summary, description, "show request access".
- Tables `dataset_tag`, `dataset_attribute`: metadata values. The allowed keys are in the tag config and attribute config tables (see `dataset-tag-config.entity.ts`, `dataset-attribute-config.entity.ts`).
- Table `dataset_release`: name, release date, dataset id.
- Dataset resources (files): storage bucket through `SupabaseStorageClient`. See `02-supabase-storage.md`.
- Cache: one DuckDB file `<cache_id>.db` in the cache folder (default `/app/duckdb_data/cache` inside the flow container, see `create_cachedb_file_plugin/paths.py`).
- WebAPI source and its daimons (the CDM, Vocabulary and Results schema pointers): in the WebAPI database. The source key is the dataset id.
- DQD results: a Prefect artifact of the flow run (`DqdService` reads it).
- DC results: tables in a results schema. `resolveDcTarget` in `services/dcTarget.ts` chooses where:
  - `webapi` dataset on Postgres, BigQuery or HANA: the run uses the source database and writes into the results schema of the dataset (`result_schema_name`). The name is used as it is, because Atlas reads the same schema through the WebAPI source.
  - Any other dataset: `DataCharacterizationService` makes a new schema name `<schemaName>_DC_<timestamp>`, or takes the name from the request.
- Cache build status: only in memory in the portal function (`cacheFlowRuns` map). Not in a table.
- Database credentials: managed by a platform API (`/trex/db`). Treat it as a black box.

## 6. Run and debug locally

- Logs: `npm run logs` in the repo root (script in the root `package.json`). Search for the class name, for example `DatasetCommandService` or `WebApiSourceService`. The gateway function logs lines such as `Creating new dataset in Portal with id ...`.
- Flow logs: the Jobs tab or the Prefect UI. See `01-prefect-ui-and-jobs.md`.
- Unit tests: `deno task test` inside `plugins/functions/dataset` and inside `plugins/functions/jobplugins` (task `test` in each `deno.json`). The portal function has no `test` task in its `deno.json`. Run `deno test --no-check --allow-all ./src/` inside `plugins/functions/portal`. This is the command of the CI job `.github/workflows/functions-portal-tests.yml`. It runs the `*.test.ts` files. The `*.spec.ts` files next to them are older tests that import `@nestjs/testing`. That package is not in `deno.json`, and `deno test` does not pick up the name `*.spec.ts`, so no command runs them.
- UI tests next to the code: `constant.test.ts`, `AddDataSourceDialog/datasetType.test.ts`, `axios/system-portal.test.ts`.
- Useful calls to try in the browser while logged in:
  - `GET /system-portal/dataset/list/systemadmin`
  - `GET /system-portal/dataset?datasetId=<id>`
  - `GET /system-portal/dataset/<id>/cache-status`
  - `POST /system-portal/dataset/<id>/sync-webapi-source`
- Common errors:
  - `400 Token dataset code is already used` or `... format is invalid`: from `dataset/router.ts`.
  - `400 Creating cache datasets is no longer supported`: the request had `cacheDatasetName` or `cacheDatasetType`.
  - `400 WebAPI-managed datasets require an OMOP data model`.
  - `502 Failed to create WebAPI source`: from `syncDatasetToWebApi`. The dataset row is already saved at this point.
  - `400 HANA datasets have no cache to refresh` and `400 Dataset has no schema to cache`: from `refreshCache` in the controller.
  - `Data Quality cannot start for dataset ...` with a list of tables: from `datasetPrerequisites.ts`.
  - `CDM version not found for dataset ...`: DQD and DC need a CDM version.
  - A 500 on every WebAPI call: read `docs/notes/open-webapi-schema-500.md`.

## 7. Traps for new developers

1. **Create and the other actions use different functions.** Create and snapshot go to the gateway `dataset` function. Update, delete, release, convert and refresh cache go straight to the portal function. Proof: `axios/gateway.ts` and `axios/system-portal.ts`.
2. **Tags, attributes and dashboards are inserted without `await` on create.** `createDataset` uses `forEach(async ...)`. The transaction can end before these inserts finish, and an error there is not caught. Proof: `dataset-command.service.ts`, `createDatasetFn`.
3. **The cache build is not awaited and its status is in memory.** After a restart of the portal function, `cache-status` says "no active job" even if a build is running. Callers must poll. `waitForCacheReady` exists but has no callers. Proof: `webapi-source.service.ts`.
4. **HANA has no cache.** `resolveCacheId` returns the database code for HANA. The menu disables "Update cache" and "Refresh cache" for HANA, and the route returns 400.
5. **Two menu items sound the same.** "Update cache" (`create-cache`) calls jobplugins directly. "Refresh cache" (`refresh-cache`) calls the portal, which then calls jobplugins and pins the cache id to the dataset id. Today no dataset type that can still be created has `create-cache` in its list.
6. **Three menu actions exist in code but are never shown.** "Create release" (`release`), "Update schema" (`update`) and "Create data mart" (`version`) are in `DataSourceRowMenu.tsx`, but no type in `ActionSelectorMap` lists them. The dialogs and backend routes still work.
7. **Delete does not drop data.** `offboardDataset` deletes rows and the WebAPI source. It does not drop the schema or delete the cache file. WebAPI and role cleanup run in the background and only log on failure.
8. **Delete of a FHIR dataset is two calls from the UI.** `DeleteStudyDialog.tsx` first calls the FHIR gateway, then the portal. If the second call fails, the two sides do not match.
9. **`type` in the dialog is not `type` in the table.** The UI sends `source` plus `webApiManaged: true`. The gateway writes `webapi`. For HANA the UI sends `hana__omop`, and the gateway still writes `webapi` when `webApiManaged` is true.
10. **`cache_id` is not always the dataset id.** For `source` rows and HANA rows it is the database code. Always use `resolveCacheId`. Proof: `dataset.entity.ts` and migration `1778417559069-fix-source-dataset-cache-id.ts`.
11. **An edit re-syncs WebAPI only if a schema name changed.** If a source looks fine but gives 500 on cohort reports, call `sync-webapi-source`. Proof: comment above `syncWebApiSource` in the controller.
12. **"Convert to WebAPI" loses role grants of the merged child.** The code logs a warning and an admin must grant the roles again. Proof: `transformToWebApi`.
13. **There are two UI apps with "datasource" in the name.** `plugins/ui/apps/datasource` is a separate app. It is not this admin page.
14. **`ActionSelector/ActionSelector.tsx` is not imported anywhere.** The live menu is `DataSourceRowMenu.tsx`.
15. **DQD on HANA runs on the source connection by default.** The Prefect variable `dc_direct_dialects_use_trex` changes this. Proof: `DqdService.createDataQualityFlowRun`, `services/dcTarget.ts`.

Recent changes worth knowing:

- "Register OMOP HANA datasets as WebAPI sources (#3780)": new OMOP HANA datasets are WebAPI-managed, and "Convert to WebAPI" works for `hana__omop`. Touched `dataset-command.service.ts`, `constant.ts`, `datasetType.ts`, `TransformToWebApiDialog.tsx`.
- "Big Query Cache Creation: Remove deprecated setting (#3774)": a small change in `plugins/flows/base/create_cachedb_file_plugin/utils.py`.

## 8. Good first tasks

These are suggestions from reading the code. They are not existing tickets.

1. Replace the three `forEach(async ...)` loops in `createDataset` with awaited loops, and add a test that a failing tag insert rolls back the dataset.
2. Decide what to do with the hidden menu actions `release`, `update` and `version`: add them to `ActionSelectorMap` for the right types, or remove the dead branches and dialogs.
3. Remove `ActionSelector/ActionSelector.tsx` if the team agrees it is dead code.
4. Remove the `console.log("Submitting form data:", formData)` line in `AddDataSourceDialog.tsx`.
5. Add a `test` task to `plugins/functions/portal/deno.json` with the command of the CI job, so the three functions work the same way. Then decide with the team what to do with the `*.spec.ts` files that no command runs: port them to `*.test.ts` or remove them.

## 9. Action to code table

Menu label -> action value -> dialog -> route -> service method -> flow. Dialog paths are relative to `plugins/ui/apps/portal/src/plugins/SystemAdmin/StudyOverview/`.

| Menu label (action value) | UI dialog file | Backend route | Service method | Prefect flow |
|---|---|---|---|---|
| Add data source (page button) | `AddDataSourceDialog/AddDataSourceDialog.tsx` | `POST /gateway/api/dataset` -> `POST /system-portal/dataset` | `DatasetRouter` `POST /` -> `DatasetCommandService.createDataset` | `create_cachedb_file_plugin` (not for HANA); plus the data model plugin, for example `omop_cdm_plugin`, when a new schema is created |
| Update metadata (page button) | none, `fetchDatamodelUpdates` in `useDataSourceController.ts` | `POST /jobplugins/datamodel/get_version_info` | `DataModelFlowService.createGetVersionInfoFlowRun` | the plugin of each dataset, action `get_version_info`; writes attributes back with `PUT /system-portal/dataset/attribute` |
| Run data quality (`data-quality`) | `AnalysisDialog/AnalysisDialog.tsx` | `POST /jobplugins/dqd/data-quality/flow-run` | `DqdService.createDataQualityFlowRun` | `dqd_plugin` |
| Run data characterization (`data-characterization`) | `AnalysisDialog/AnalysisDialog.tsx` | `POST /jobplugins/dqd/data-characterization/flow-run` | `DataCharacterizationService.createDataCharacterizationFlowRun` | `data_characterization_plugin` |
| Create data mart (`version`) - hidden | `CopyStudyDialog/CopyStudyDialog.tsx` | `POST /gateway/api/dataset/snapshot` -> `POST /system-portal/dataset/snapshot` -> `POST /jobplugins/cachedb/create-file` | `DatasetCommandService.createDatasetSnapshot` | `create_cachedb_file_plugin` |
| Update schema (`update`) - hidden | `UpdateSchemaDialog/UpdateSchemaDialog.tsx` | `PUT /gateway/api/db/schema` -> `POST /jobplugins/datamodel/create_datamodel_run` | `DBRouter` `PUT /schema` -> `DataModelFlowService.createDatamodelFlowRun` | the plugin of the data model, action `update_datamodel` |
| Create release (`release`) - hidden | `CreateReleaseDialog/CreateReleaseDialog.tsx` | `POST /system-portal/dataset/release` | `DatasetCommandService.createRelease` | none |
| Update cache (`create-cache`) | `CreateCacheDialog/CreateCacheDialog.tsx` | `POST /jobplugins/cachedb/create-file` | `CachedbController.createCachedbFileFlowRun` -> `CachedbService.createCachedbFileFlowRun` | `create_cachedb_file_plugin` |
| Refresh cache (`refresh-cache`) | `RefreshCacheDialog/RefreshCacheDialog.tsx` | `POST /system-portal/dataset/:id/refresh-cache` -> `POST /jobplugins/cachedb/create-file` | `WebApiSourceService.refreshCache` | `create_cachedb_file_plugin` |
| Setup semantic search (`setup-semantic-search`) | `SetupSemanticSearchDialog/SetupSemanticSearchDialog.tsx` | `POST /jobplugins/search-embedding/create` | not covered here | `search_embedding_plugin` |
| Convert to WebAPI (`transform-to-webapi`) | `TransformToWebApiDialog/TransformToWebApiDialog.tsx` | `POST /system-portal/dataset/:id/transform-to-webapi` | `DatasetCommandService.transformToWebApi` -> `syncDatasetToWebApi` | `create_cachedb_file_plugin` (not for HANA) |
| Source information (`info`) | `SourceInformationDialog/SourceInformationDialog.tsx` | read only, through `api.systemPortal` | not covered here | none |
| Edit data source (`metadata`) | `UpdateDataSourceDialog/UpdateDataSourceDialog.tsx` | `PUT /system-portal/dataset` | `DatasetCommandService.updateDatasetDetailMetadata` | none, unless a schema name changed (then WebAPI re-sync and cache build) |
| Update permissions (`permissions`) | `PermissionsDialog/PermissionsDialog.tsx` | `POST /usermgmt/api/user-group/register-study-roles`, `.../withdraw-study-roles` | `UserGroupRouter` in `alp-usermgmt` | none |
| Manage resources (`resources`) | `DatasetResourcesDialog/DatasetResourcesDialog.tsx` | `system-portal/dataset/resource` (`GET list`, `POST`, `GET :fileName/download`, `DELETE :fileName`) | `ResourceService` | none |
| Manage metadata (`manage-metadata`) | `ManageMetadataDialog/ManageMetadataDialog.tsx` | `PUT /system-portal/dataset`; attribute config under `system-portal/dataset/metadata-config/attribute` | `DatasetCommandService.updateDatasetDetailMetadata`; `metadata-config.service.ts` | none |
| Manage dashboard (`manage-dashboard`) | `ManageViewerDialog/ManageViewerDialog.tsx` | see `04-dashboards.md` | see `04-dashboards.md` | see `04-dashboards.md` |
| Delete data source (`delete`) | `DeleteStudyDialog/DeleteStudyDialog.tsx` | `DELETE /system-portal/dataset?datasetId=` (FHIR: first a call to the FHIR gateway) | `DatasetCommandService.offboardDataset` | none |

No menu item exists for `POST /system-portal/dataset/:id/sync-webapi-source` (`syncWebApiSource`), `GET /system-portal/dataset/:id/cache-status` (`getCacheStatus`) and `POST /system-portal/webapi/resync-sources` (`resyncAllSources`). Call them by hand.
