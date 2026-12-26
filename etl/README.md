# ETL

Open `/etl/` from Atlas or follow the ETL link in Admin. The former embedded paths
`/d2e/portal/systemadmin/etl`, `/d2e/portal/etl` and `/d2e/portal/etl/etl`
redirect to the standalone portal. The Admin entry retains its mapping suggestion
setting. The source query parameter only changes the editor presentation.
D2E authenticates users, handles the OIDC callback and enforces API permissions.

| Package | Responsibility |
| --- | --- |
| `@data2evidence/etl-ui` | Portal, editor, mapping and concept mapping |
| `@data2evidence/etl-functions` | `/etl-api`, `/backend`, `/white-rabbit`, `/concept-mapping`, `/data-mapping` and mapping initializers |
| `@data2evidence/data-transformation-flow` | Ten existing deployments on the `etl` queue |

The platform owns identity, shared libraries, storage, Prefect, cancellation, run
state and the Jobplugins schema. Existing Jobplugins editor requests go through
the compatibility adapter. Keep `SERVICE_ROUTES.jobplugins` or `SERVICE_ROUTES.trex`
pointing at the trusted internal Trex gateway. Existing template repositories,
storage keys, queue, deployment names and worker image names stay unchanged.

## Worker settings

Install all three packages in every deployment. Use `D2E_ETL_WORKER=false` or
`--no-etl` with the CLI to omit the local worker. Compose starts it with
`--profile etl`. Helm uses `dataflowWorker.etl.enabled`. The portal and APIs
remain available with the worker off. A remote worker polling the same queue
can execute jobs. A confirmed non-ready queue returns HTTP 503 for immediate
requests. Scheduled requests bypass that check. A queue lookup failure retains
the platform's existing behavior and allows submission.

## Build and test

Run from the repository root. Use Node 24 for the contract tests, Bun 1.3.14
for this UI and Deno 2 for functions. Run staging again after shared files change.
Edit the shell under `etl/ui/portal`. The generated `etl/ui/apps/portal`,
shared libraries and `etl/functions/_shared` are replaced on each staging run.

```sh
node etl/ui/scripts/prepare.mjs
(cd etl/ui && bun install --frozen-lockfile && bun pm pack)
node etl/functions/scripts/prepare.mjs
node etl/tests/contracts.test.mjs
(cd plugins/functions/jobplugins && deno task test)
(cd etl/functions/etl && deno install --node-modules-dir && deno task test)
(cd etl/functions/etl && deno test -A --no-check --node-modules-dir=none --config deno.json ../../tests/repository.test.mjs ../../tests/upgrade.test.mjs)
(cd etl/flows/data_transformation && npm pack)
python3 plugins/flows/build/sync_aarch64_renv_lock.py --check etl/flows/data_transformation
```

The database tests start disposable PostgreSQL instances with PGlite and use
loopback port 15438. The CI plugin matrix installs the Trex CLI from the D2E
Azure feed and builds the function package at its runtime path. For local
development, Compose mounts the ETL functions and platform shared sources.
To serve local UI builds, build the platform UI too and append
`-f etl/compose.local.yml` after `-f docker-compose-local.yml`.

## Upgrade and rollback

1. Review access counts for the retired routes below and check external clients,
   notebook cells, active jobs and schedules. Drain affected submissions. Back up
   PostgreSQL, object storage and Prefect metadata. Rehearse on a sanitized copy.
2. Run `psql -X -v ON_ERROR_STOP=1 -f etl/scripts/preflight.sql` against the D2E
   database before and after cutover. Capture notices as well as standard output.
   Compare graph checksums, IDs, revisions, last runs, flags and suggestions.
   Review legacy Trex differences against the backup. Some reflect later edits
   or intentional deletions. Resolve real gaps with a reviewed forward repair.
   Never replay or reverse the historical copy migration. Its down path deletes
   all canvases and graphs.
3. Pause edits during cutover. Deploy the matching platform and ETL packages
   together, replacing older registrations. Environments with an explicit
   `PLUGINS_FROM_REGISTRY` list must include both new packages. Keep the
   existing transformation package once. Preserve `jobplugins.knex_migrations`.
   Only `jobplugins-init` manages this schema. Its new migration adds missing
   nullable score and display-name columns. ETL checks all mapped columns at
   startup and never synchronizes the schema.
4. Verify old bookmarks, role access, saving, reopening, copying, import/export,
   file downloads, mapping flags and suggestions. Compare deployment IDs and
   schedules. Check local and remote execution, scans, cancellation and history,
   Loyalty Score, EQ5D5L, DQD and both notebook modes before restoring traffic.
5. For rollback, freeze writes and retain the upgraded schema and migration
   source with the earlier compatible application artifacts. Older Knex bundles
   can reject an unfamiliar migration ledger entry. If reverting the initializer
   too, use the new bundle to migrate down **only**
   `20260902120000_complete_mapping_suggestion_columns.ts` by name. Its down
   operation preserves the columns. Never roll back the entire batch.
   Verify a revision created after upgrade still opens and confirm schedules
   and permissions before resuming edits.

## Removed in this release

The deprecated Analysis Flow editor and its three submission surfaces have
been retired. Old researcher bookmarks show the retirement notice.

- `/jobplugins/analysisflow/*`
- `POST /jobplugins/prefect/analysis-run/:id`
- `POST /jobplugins/researcher/analysis-ui/flow-run`

Existing analysis graphs and results remain stored. Legacy user artifacts
are read-only. Jupyter's `/jobplugins/prefect/jupyter-kernel/flow-run/strategus`,
the Strategus deployment, results APIs, study execution and DQD remain in D2E.
