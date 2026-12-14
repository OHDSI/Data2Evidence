# Supabase storage

> Time in session: 6 minutes

## 1. What it is

Storage is the file store of D2E. It keeps files that do not fit in a database table: uploaded dataset documents, files for data transformation nodes, Strategus result zips and dashboard files.
It speaks the Supabase Storage REST API (buckets and objects). A bucket is a named top-level folder. An object is one file in a bucket.
Only backend code calls storage. The browser and the Python flows go through a backend function.

## 2. How it works end to end

```mermaid
flowchart LR
  UI[Browser UI] -->|user token| FN[Backend function<br/>portal, jobplugins, strategus-analysis,<br/>dataset, metadata-api]
  FLOW[Python flow] -->|client credential token| FN
  FN -->|service token| ST["/trex/storage/v1<br/>inside the trex service"]
  ST --> VOL[(docker volume<br/>supabase-storage-data)]
  ST --> PG[(Postgres schema storage<br/>buckets, objects)]
```

1. Storage runs inside the main `trex` container. It is served at `/trex/storage/v1`. How it is embedded is out of scope here. Treat it as a black box.
2. File bytes go to the docker volume `supabase-storage-data`, mounted in trex at `/usr/src/data/storage` (`STORAGE_FILE_BACKEND_PATH` in `docker-compose.yml`).
3. File metadata (bucket, path, size) goes to Postgres, schema `storage`, tables `buckets` and `objects`.
4. A backend function gets the URL from the service route `supabaseStorage` (service routes JSON in `docker-compose.yml`). Sibyl `metadata-api` uses the env `STORAGE_BASE_URL` instead.
5. The function sends `Authorization: Bearer <SUPABASE_STORAGE_JWT_TOKEN>`. This is a JWT with role `service_role`. `d2e init` creates it (`generate_jwt` in `scripts/cli.ts`) and signs it with `SUPABASE_STORAGE_JWT_SECRET`. Storage checks it with the same secret (`STORAGE_JWT_SECRET`).
6. The service token can read and write every bucket (policy `d2e_service_role_all`). So the access check for the user must happen in the function, before it calls storage. The route scopes are in `plugins/functions/package.json` (for example `portal.supabaseStorage.read`, `strategus.results.write`).
7. Flow code does not use the service token. It calls the portal or jobplugins routes with a client credential token (`get_options` in `plugins/flows/_shared_flow_utils/api/SupabaseStorageAPI.py`). The service route `dataflowStorage` points to `/system-portal/supabase-storage`. One exception is in the worker itself, not in flow code: see "Flow plugin files" below.

### Buckets

| Bucket | What is stored (object path) | Written by | Read by |
|---|---|---|---|
| `portal-datasets-resources` | Dataset resource files. `datasets/<datasetId>/<file>` | Portal UI `DatasetResourcesDialog` -> `system-portal/dataset/resource` (`ResourceService`) | Same service (`list`, `download`) |
| `data-transformation` | Files of a data transformation node, White Rabbit scan reports. `data-transformation/<nodeId>/<file>` | UI -> `/jobplugins/dataflow/node/file` -> portal `upload/file`. Also `upload_scan_report_to_supabase_storage` in `plugins/flows/data_transformation/white_rabbit_plugin/tasks.py` | Flows through `SupabaseStorageAPI.py` (`csvutils.py`, White Rabbit flow) |
| `strategus-results` | One uploaded result zip per study. `<studyId>/<file>.zip` | UI `UploadStrategusResultsDialog` -> `/jobplugins/strategus-results/upload` (`StrategusResultsController`) -> portal | `uploadResultsFromStorage` in `PrefectService.ts`, then the flow through `StrategusResultsStorageAPI.py` |
| `strategus-results-store` | Result zips with a DB row each. `<uuid>/<file>` | Strategus flow through `StrategusResultsAPI.py` -> `POST /strategus/results` (`StrategusResultsService.createResult`) | `GET /strategus/results/:id/download`, called by the studies plugin (`plugins/atlas/trex-notebook/plugins/studies/src/api/resultsApi.ts`) |
| `portal-datasets-graphs` (public) | Shinylive dashboard files. Read path: `<datasetId>/dashboard/<datasetId>_<type>_<name>_<language>/...` | Flows through `upload_graphs_folder` in `PortalServerAPI.py` -> portal `upload/folder` | `ShinyLiveService` in the dataset function, route `/shiny-live/:resourceId`. See `04-dashboards.md` |
| `analysis-results` | Zip of one Sibyl analysis run. `<definitionId or jobId>/<jobId>.zip` | `POST /results/publish` in `plugins/sibyl_functions/metadata-api/index.ts` | `POST /results/sign` in the same file. It returns a signed download URL |

**Flow plugin files.** The flow worker can also read storage directly. `services/alp-dataflow-gen-worker/provision-envs.sh` downloads a flow plugin tarball from `TREX_STORAGE_URL/object/<path>`. It does this only when a Prefect deployment has a `plugin_artifact` value. If not, the worker uses the flow code that is built into its image. There is no fixed bucket name: the bucket is the first part of `path` in `plugin_artifact`. For this download the worker container has the service token in the env `TREX_STORAGE_SERVICE_KEY` (`docker-compose.yml`). No flow code reads that env.

### How buckets and tables are created

- **Tables:** the init function `plugins/functions/supabase-storage-init/index.ts` runs knex migrations with the admin DB user. It creates `storage.buckets`, `storage.objects`, the multipart tables, views in `public`, the role `service_role` and the two `d2e_service_role_all` policies. It is registered in `plugins/functions/package.json` (init entry `/supabase-storage-init`, env block `supabase-storage`).
- **Buckets:** no migration creates a bucket. Each client creates its bucket lazily (on first use):
  - Portal: `managedBuckets` and `ensureBucket` in `supabase.storage.client.ts`. It tries at startup and again before each write.
  - Strategus: `ensureBucket` in `plugins/functions/strategus-analysis/src/results/services.ts`, called at boot in `index.ts` and before each upload.
  - Sibyl: `ensureBucket` in `metadata-api/index.ts`, called on each publish.

## 3. Demo steps

1. Open `docker-compose.yml`, search `STORAGE_FILE_BACKEND_PATH`. Point at the storage env block of the trex service and the comment above it.
2. In the portal, open the dataset resources dialog (component `DatasetResourcesDialog`) and upload a small file.
3. In browser dev tools, show the request. It goes to `system-portal/dataset/resource`, not to `/trex/storage/v1`.
4. Open `plugins/functions/portal/src/supabase-storage/supabase.storage.client.ts`. Point at `managedBuckets`, `ensureBucket` and `upload`.
5. In Postgres, show the new row: `select bucket_id, name, created_at from storage.objects order by created_at desc limit 5;`
6. Show the bucket table above and say which feature owns each bucket.

## 4. Code map

**Backend clients (TypeScript)**

| Path | What it does |
|---|---|
| `plugins/functions/portal/src/supabase-storage/supabase.storage.client.ts` | `SupabaseStorageClient` of the portal. Most features use it. Lazy bucket creation. |
| `plugins/functions/portal/src/supabase-storage/supabase.storage.controller.ts` | REST routes under `/system-portal/supabase-storage/*` for jobplugins and flows. |
| `plugins/functions/portal/src/supabase-storage/bucket.util.ts` | `isBucketAlreadyExists`, `isBucketNotFound`. Has a test file next to it. |
| `plugins/functions/portal/src/dataset/resource/resource.service.ts` | Dataset resources on the default bucket. |
| `plugins/functions/strategus-analysis/src/storage/SupabaseStorageClient.ts` | Second, separate client. Streams downloads and checks paths (`assertSafePath`). |
| `plugins/functions/strategus-analysis/src/results/routes.ts`, `services.ts` | `/strategus/results` routes and the DB row logic. |
| `plugins/functions/dataset/services/shinylive.service.ts` | Third client, read and delete only, for the public bucket. |
| `plugins/sibyl_functions/metadata-api/index.ts` | Fourth client: helper functions `ensureBucket`, `uploadObject`, `signObject`. |
| `plugins/functions/jobplugins/src/api/PortalServerAPI.ts` | jobplugins calls the portal storage routes. No direct storage call. |
| `plugins/functions/jobplugins/src/controllers/StrategusResultsController.ts` | `/jobplugins/strategus-results/*` for the upload dialog. |

**Which client to copy:** the code does not name one standard. For a new feature in the portal, reuse the portal client. For large files, read the comment at the top of the Strategus client first: it explains why it does not go through the portal routes.

**Flow side (Python)**

| Path | What it does |
|---|---|
| `plugins/flows/_shared_flow_utils/api/SupabaseStorageAPI.py` | Node files in `data-transformation`, through the portal routes. |
| `plugins/flows/_shared_flow_utils/api/StrategusResultsStorageAPI.py` | Zips in `strategus-results`, through jobplugins. |
| `plugins/flows/_shared_flow_utils/api/StrategusResultsAPI.py` | Uploads to `/strategus/results` (bucket `strategus-results-store`). |

**UI, migrations, config**

| Path | What it does |
|---|---|
| `plugins/ui/apps/portal/src/axios/strategus-results.ts` | UI calls for the Strategus upload dialog. |
| `plugins/ui/apps/portal/src/plugins/SystemAdmin/StudyOverview/UploadStrategusResultsDialog/` | Upload example in the UI. |
| `plugins/functions/supabase-storage-init/src/db/migrations/` | Storage tables, grants and policies. |
| `docker-compose.yml` | Storage env of trex, volume `supabase-storage-data`, one-shot container `trex-storage-owner` (fixes file ownership of the volume once). |
| `plugins/functions/package.json` | Env blocks (`DATA_TRANSFORMATION_BUCKET`, `STRATEGUS_RESULTS_BUCKET`) and route scopes. |

## 5. Where the data is stored

- File bytes: docker volume `supabase-storage-data`, path `/usr/src/data/storage` in the trex container. The folder layout inside is not confirmed.
- `storage.buckets`, `storage.objects`: one row per bucket and per file. Database `PG_DB_NAME` (default `alp`). Views `public.buckets` and `public.objects` show the same rows.
- `strategus.results` (entity `StrategusResult`): one row per zip in `strategus-results-store`, with columns `bucket` and `storage_path`.
- `_config.notebook.analysis_result`: one row per zip in `analysis-results`, with `storage_bucket` and `storage_key`.
- `/tmp/shinylive/...` in the dataset function: local copy of dashboard files (`getStaticFilesDir`). It is a cache, not the source.

## 6. Run and debug locally

- Logs: `npm run logs` (script in the root `package.json`). The clients log each request, for example `Uploading file: ... to bucket: ...`.
- Is the file there? Query `storage.objects` (see demo step 5). Is the bucket there? `select id, public from storage.buckets;`
- List through the API with a user token: `GET /system-portal/supabase-storage/strategus-results/list?bucket=<bucket>&prefix=<prefix>` or `GET /system-portal/dataset/resource/list`.
- Tests: `deno test -A --no-check --config deno.json tests/` in `plugins/functions/strategus-analysis` (task `test` in its `deno.json`). It covers `storage-client.test.ts` and the results routes.
- Common errors:
  - Bucket create returns HTTP 400 with `"statusCode":"409"` in the body. This means "already exists". It is not an error (`bucket.util.ts`).
  - A missing bucket also returns HTTP 400, with `"statusCode":"404"` in the body.
  - `NoSuchBucket` for a bucket that exists: the `service_role` policy is missing. See migration `20260824000000_service_role_buckets_policy.ts`.
  - `Bucket ... not created at startup, retrying on first write`: storage was not ready when the function started. It is a warning. The next write creates the bucket.

## 7. Traps for new developers

- **Two Strategus buckets.** `strategus-results` (manual upload, keyed by study, hard-coded in `StrategusResultsController.ts` and `PrefectService.ts`) and `strategus-results-store` (keyed by uuid with a DB row, default in `strategus-analysis/src/env.ts`). They are different features.
- **Not S3.** `STORAGE_S3_BUCKET: stub` in `docker-compose.yml` is only a placeholder. Files are on the docker volume.
- **No MinIO.** `MINIO__*` env names, the route `"minio": ""` and the volume `minio-data-1` are still in `docker-compose.yml` and `plugins/functions/package.json`. There is no MinIO service.
- **Old plan doc.** `docs/plans/supabase-storage-internal-tls.md` describes a separate `supabase-storage` container. That container is retired (comment above `STORAGE_FILE_BACKEND_PATH`).
- **Routes that accept any bucket.** `strategus-results/*` in `supabase.storage.controller.ts` take `bucket` from the query string. `/results/sign` in `metadata-api/index.ts` takes `bucket` and `key` from the body. Only the route scope protects them.
- **Portal routes return base64.** `get/file` and `strategus-results/download` load the whole file in memory and return it as base64 JSON. Do not use them for large files.
- **Upload replaces.** The portal client sends `x-upsert: true`. The Strategus upload route also deletes all older files of the study first.
- **Bucket name in two places.** The controller passes the literal `"data-transformation"`. The client creates the bucket named in env `DATA_TRANSFORMATION_BUCKET`. If you change one, change both.
- **A new bucket is not created by itself.** `ensureBucket` in the portal client does nothing for names that are not in `managedBuckets`.
- **Two copies of metadata-api.** `plugins/sibyl_functions/metadata-api/index.ts` and `plugins/atlas/trex-notebook/plugins/metadata-api/functions/index.ts` (submodule) both use `analysis-results`.

## 8. Good first tasks

These are suggestions, not existing tickets.

1. Share one "bucket already exists" helper. Today it is in `bucket.util.ts`, copied in the Strategus client, and written again as a regex in `metadata-api/index.ts`.
2. Add tests for the portal `SupabaseStorageClient`. Only `bucket.util.test.ts` exists there.
3. Add an allow-list for the `bucket` query parameter of the portal `strategus-results/*` routes.
4. Reuse `assertSafePath` from the Strategus client in the portal client (`uploadDirect`, `uploadFolder` build URLs from raw input).
5. Remove the MinIO leftovers (env names, empty route, unused volume, commented `MinioClient` in `resource.service.spec.ts`).
