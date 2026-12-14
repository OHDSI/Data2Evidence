# Concept mapping

> Time in session: 8 minutes

## 1. What it is

Source data often uses local codes or free text ("Paracetamol", "HbA1c high"). OMOP needs standard concepts (rows of the vocabulary `concept` table with `standard_concept = 'S'`).
Concept mapping is the work of choosing one standard concept for each source code.
In D2E it is one node type (`concept_mapping_node`) in the ETL flow canvas. The node opens a 3-step wizard in a drawer.
Several users can work on the same node: one suggests a concept, another approves it.

The canvas itself is explained in `05-white-rabbit-and-rabbit-in-a-hat.md`. This doc starts when the node is already on the canvas.

## 2. How it works end to end

```mermaid
flowchart LR
    D[ConceptMappingDrawer<br/>flow app] -->|loads module.js| W[concept-mapping app<br/>3-step wizard]
    W -->|dataset list| SP[system-portal]
    W -->|candidate concepts| T[terminology-svc]
    T --> V[(vocab schema of<br/>the chosen dataset)]
    W -->|suggest, approve, flag| JP[jobplugins<br/>/concept-mapping-suggestions]
    JP --> PG[(Postgres schema jobplugins)]
    W -->|onChange: rows + wizard state| D
    D -->|saved with the canvas| N[node data]
    N --> PY[ConceptMappingNode<br/>nodes.py]
```

1. **Open.** `ConceptMappingDrawer.tsx` renders the plugin `/resources/concept-mapping/module.js` and passes `data`, `onChange`, `dataflowId`, `nodeId` and `onSaveAndClose`. The wizard is in `StepFlow.tsx`.
2. **Step 1, "Source & dataset"** (`Step1Source.tsx`). The user uploads a CSV. It is parsed in the browser with PapaParse (`CsvReader.tsx`). No backend call for the file. Each row gets a `sourceRowId` (a UUID, made in `sourceDataToCsvData` in `source-adapter.ts`). The user also picks a dataset. The list comes from `GET system-portal/dataset/list/systemadmin`. "Next" is enabled by `canProceedStep1` in `gating.ts`.
3. **Step 2, "Column mapping"** (`Step2ColumnMapping.tsx`). The user says which CSV column is the source code, the source name, the frequency and the description. Code and name are required (`canProceedStep2`). An optional domain column calls `GET /terminology/concept/filter-options?datasetId=...` to list the domains.
4. **Step 3, "Concept mapping"** (`Step3ConceptMapping.tsx` -> `MappingTable.tsx` + `MappingDrawer.tsx`).
   - "Recommend concept" sends the source name of each row to `POST /terminology/concept/getStandardConcepts`. The service returns the single best standard concept per row, with a match score. This fills the row in browser state only.
   - "Suggest" opens the terminology search. This search is a different app (`concept-sets`). `MappingDrawer` opens it with the window event `alp-terminology-open` and mode `CONCEPT_MAPPING`. A picked concept is saved with `POST /jobplugins/concept-mapping-suggestions`.
   - "Approve", "Uncheck" and "Flag" call `POST .../:id/approve`, `POST .../:id/unapprove` and `PUT .../row-flag`.
   - The status chip (Unchecked, Suggested (N), Approved) is computed from the backend rows by `deriveRowStatus.ts`. It is not stored.
5. **Save.** Every state change goes back to the drawer through `onChange`. "Save" calls `saveAndClose`, which writes the node into the redux store and opens the normal save dialog of the canvas. "Download as CSV" exports only rows that are approved and not flagged (`buildApprovedConceptMappingCsv` in `utils/Export.ts`).
6. **Run.** When the dataflow runs, `ConceptMappingNode.task` in `nodes.py` reads `csvData.data` from the node data and returns a pandas DataFrame. See trap 1: today this does not line up with what the UI saves.

**Why the dataset choice matters.** Both terminology calls send `datasetId`. `CachedbService.createCacheDBService` in `terminology-svc/src/services/cachedb.ts` reads the dataset details and searches the vocabulary schema of that dataset (`vocabSchemaName`). A different dataset can have a different vocabulary version, so the candidates and the concept IDs can differ. For this reason the dataset dropdown is locked after the first "Next" (`mappingStarted` in `WizardState`).

**Backend rules to know** (`ConceptMappingSuggestionService.ts`):
- One row can have many suggestions, but only one per concept (unique on dataflow, node, row, concept). A duplicate gives HTTP 409 (`ConflictError`).
- `approve` deletes all other suggestions of the row. An approved row has exactly one suggestion.
- `addSuggestion` on a row that is already approved removes the approval first.
- Changing the source or the dataset in Step 1 calls `DELETE /jobplugins/concept-mapping-suggestions` and clears everything for the node (`handleResetDownstream` in `StepFlow.tsx`).

## 3. Demo steps

1. Open the ETL canvas (see doc 05) and open a saved dataflow. Point out: use a saved dataflow, because suggestions are keyed by `dataflowId` + `nodeId` (see section 6).
2. Add a "Concept mapping" node. Point out: it has no connection handles (trap 2). Click the settings icon.
3. Step 1: upload `plugins/ui/apps/concept-mapping/sampleCSV/healthcare_dataset.csv`. Show the greyed-out "Connect an SQL or Python output node" card. Pick a dataset and keep "Load concept recommendation by default" checked. Click "Next".
4. Step 2: set "Source code column" and "Source name column" to `Medical Condition`. Click "Next".
5. Step 3: recommendations load by themselves. Open the browser network tab and show the `getStandardConcepts` call.
6. On one row click "Suggest", pick a concept. Show the `POST concept-mapping-suggestions` call and the chip "Suggested (1)".
7. Click "Approve" on that row, then "Flag" on another row. Show the "Checked by" column.
8. Click "Download as CSV", then "Save". Reopen the node: it opens on Step 3 again and the dataset is locked.

## 4. Code map

**UI**

| Path | What it does |
|---|---|
| `plugins/ui/apps/flow/src/features/flow/containers/Node/NodeTypes/ConceptMappingNode/ConceptMappingNode.tsx` | The node on the canvas. No handles. |
| `.../ConceptMappingNode/ConceptMappingDrawer.tsx` | Hosts the plugin. `pluginData`, `persistAndClose`, `saveAndClose`. |
| `plugins/ui/apps/concept-mapping/src/Overview/Overview.tsx` | Loads saved node data into state and sends changes back with `onChange`. |
| `plugins/ui/apps/concept-mapping/src/Steps/` | `StepFlow.tsx`, `Step1Source.tsx`, `Step2ColumnMapping.tsx`, `Step3ConceptMapping.tsx`, `gating.ts`. |
| `plugins/ui/apps/concept-mapping/src/components/MappingTable/MappingTable.tsx` | Step 3 table. `recommendConcepts`, `approveRowCore`, bulk actions. |
| `plugins/ui/apps/concept-mapping/src/components/MappingDrawer/MappingDrawer.tsx` | Opens the terminology search and saves the picked concept. |
| `plugins/ui/apps/concept-mapping/src/axios/` | One file per backend: `terminology.ts`, `concept-mapping-suggestions.ts`, `system-portal.ts`, `concept-mapping.ts` (older path). |
| `plugins/ui/apps/concept-mapping/src/Context/reducers/` | Reducer state. `wizard.ts` and `mapping-data.ts` are the important ones. |

**Backend functions**

| Path | What it does |
|---|---|
| `plugins/functions/jobplugins/index.ts` | Mounts the router at `/jobplugins/concept-mapping-suggestions`. |
| `plugins/functions/jobplugins/src/controllers/ConceptMappingSuggestionController.ts` | Routes and input checks. Reads the user from the JWT (`getSub`). |
| `plugins/functions/jobplugins/src/services/ConceptMappingSuggestionService.ts` | Business rules and transactions. |
| `plugins/functions/jobplugins/src/entities/ConceptMappingSuggestion.ts`, `ConceptMappingRowFlag.ts` | TypeORM entities for the two tables. |
| `plugins/functions/terminology-svc/src/routes.ts`, `src/controllers/concept.ts` | `getConceptFilterOptions`, `getStandardConcepts`. |
| `plugins/functions/concept-mapping/src/concept-mapping/routes.ts`, `services.ts` | Older path, see section 9. |

**Flow, migration, config**

| Path | What it does |
|---|---|
| `plugins/flows/data_transformation/dataflow_ui_plugin/nodes.py` | `ConceptMappingNode` (run time). |
| `plugins/flows/data_transformation/dataflow_ui_plugin/types.py` | `ConceptMappingType`, the pydantic model for one row. |
| `plugins/functions/jobplugins-init/src/db/migrations/20260805120000_create_concept_mapping_suggestion_tables.ts` | Creates the two tables. |
| `plugins/ui/package.json` | Serves `/resources/concept-mapping`. |
| `plugins/functions/package.json` | Route `/concept-mapping` to the older function. Scopes `conceptmapping.read`, `conceptmapping.post`. |

## 5. Where the data is stored

- `jobplugins.concept_mapping_suggestion` (Postgres): one row per suggested concept. Keys: `dataflow_id`, `node_id`, `source_row_id`, `target_concept_id`. Has `is_approved`, `suggested_by`, `suggested_by_name`, `approved_by_name`, `score`.
- `jobplugins.concept_mapping_row_flag` (Postgres): one row per flagged source row. Primary key `dataflow_id`, `node_id`, `source_row_id`.
- Node data inside the saved dataflow: all CSV rows (`csvData`), `columnMapping`, the `wizard` state (step, dataset, source), `databaseCode`, `schemaName`. The CSV file itself is not stored anywhere else.
- `<dataset schema>.source_to_concept_map` (OMOP table): only the older path touches it. Not written from the UI today.
- Browser storage: none. An unsaved wizard lives only in React state and the redux node.

## 6. Run and debug locally

- UI build: `yarn build` in `plugins/ui/apps/concept-mapping` writes to `plugins/ui/resources/concept-mapping` (see `outDir` in `vite.config.ts`). To serve local UI builds, `docker-compose-local.yml` has a commented volume line marked "For local ui development only".
- UI unit tests: `yarn test:unit` in the same folder (Vitest).
- Backend tests: `deno task test` in `plugins/functions/jobplugins` runs `tests/`, which includes `concept-mapping-suggestion-controller.test.ts`.
- Terminology: `deno task trial-run-server` in `plugins/functions/terminology-svc` checks for import and type errors. `openapi-docs.yml` lists the API.
- Logs: both functions log with `console`. Search the function logs for `Error in ConceptMappingSuggestionController`.
- Browser: all calls are visible in the network tab. Filter on `concept-mapping-suggestions` or `terminology`.
- Common errors: 409 (same concept suggested twice on one row), 401 (no `sub` claim in the token), 400 (a required field is missing in a direct API call).
- Buttons do nothing? If the drawer has no `dataflowId` (it starts as `undefined` in `plugins/ui/apps/flow/src/features/flow/reducers.ts`), `MappingTable` skips all suggestion calls without an error.

## 7. Traps for new developers

1. **Run time and UI do not agree.** `ConceptMappingNode.task` keeps only rows with `status == "checked"`, and `ConceptMappingType` needs a field `source_code`. The UI saves every row with `status: "unchecked"` (`sourceDataToCsvData`, `setMultipleMapping`) and keeps the raw CSV column names. Approvals are only in Postgres, and the Python node never reads those tables. From reading the code, a run gives an empty table, or a validation error if the CSV has no `source_code` column. Not confirmed by a real run.
2. **The node cannot be connected.** `ConceptMappingNode.tsx` sets `LeftHandle={null}` and `RightHandle={null}`. So there is no "next node" on the canvas today. The code for a connected SQL or Python source still exists in `Step1Source.tsx` (`sourceNode`, `manualColumns`) but cannot be reached. `flow.py` also lists the node under "nodes that do not accept input".
3. **Migration is behind the entity.** The migration does not create `score`, `suggested_by_name` or `approved_by_name`. They exist only because `plugins/functions/jobplugins/src/db/datasource.ts` has `synchronize: true`, so TypeORM adds them at start.
4. **No standalone page.** The app is only a plugin for the drawer. `main.tsx` has mock metadata for `yarn start`, but without `dataflowId` and `nodeId` the suggestion calls are skipped.
5. **Recommended concepts are not persisted as suggestions.** They live in `csvData` until the user approves the row. Then `approveRowCore` first posts the suggestion and then approves it.
6. **The app README is old.** `plugins/ui/apps/concept-mapping/README.md` names a volume path that is not in `docker-compose-local.yml`.
7. **Dead props and files.** `mappingSuggestion` is passed by the drawer but the concept-mapping app never reads it (it belongs to the `mapping` app). `ImportDialog.tsx`, `SavedMappingsTable.tsx` and `utils/StringToBinary.ts` have no caller.
8. **Hidden test file.** `plugins/functions/jobplugins/src/services/__tests__/ConceptMappingSuggestionService.test.ts` is not under `tests/`, so `deno task test` does not run it.
9. **No dedicated scope.** The suggestion routes are covered only by the general `^/jobplugins(.*)` rule in `plugins/functions/package.json`.

## 8. Good first tasks

These are suggestions, not existing tickets.

- Add a migration for the three missing columns (trap 3).
- Make `ConceptMappingNode` in `nodes.py` use approved suggestions, or make the UI save what the node expects (trap 1). Needs a design decision first.
- Move or include the service test so that `deno task test` runs it (trap 8).
- In `plugins/functions/concept-mapping/src/concept-mapping/routes.ts`, the POST handler sends a 400 on a validation error but does not `return`. Add the `return` and a test.
- Remove the dead files and the unused `mappingSuggestion` prop (trap 7), and update the README (trap 6).

## 9. The older path and where the feature is going

**Older path: `source_to_concept_map`.** The function `plugins/functions/concept-mapping` has two routes on `/concept-mapping`:
- `GET ?databaseCode=&schemaName=` runs `SELECT * FROM <schema>.source_to_concept_map` (`getSourceToConceptMappings`).
- `POST` inserts rows (`saveSourceToConceptMappings`). The body field `conceptMappings` is zlib-compressed JSON in base64 (`convertZlibBase64ToJson`).

State in the UI today: the function is still registered and the client is still in `axios/concept-mapping.ts`, but nothing calls it. `saveConceptMappings` has no caller. `getConceptMappings` is called only by `SavedMappingsTable.tsx`, which is not rendered. So the UI does not read or write `source_to_concept_map`. The only outputs are the suggestion tables, the node data and the CSV download.

**Direction.** `docs/plans/concept-mapping-data-source-redesign.md` is a local file (`docs/plans/` is in `.gitignore`, so you may not have it). It describes the first step of the redesign: a "Data source" panel and a "Select a dataset" panel, with the old tabs and the "Save to Database" button hidden. The code has already moved further than this plan, to the 3-step wizard with multi-user suggestions.

| Plan item | In the code? |
|---|---|
| Vitest setup for the app | Yes (`vitest.config.ts`, script `test:unit`; the plan said `test`). |
| "Data source" and "Select a dataset" panels | Yes, as Step 1 of the wizard, not inside `Overview.tsx`. |
| "Connect an SQL or Python output node" shown but disabled | Yes (`Step1Source.tsx`). |
| Old tabs and "Save to Database" hidden with CSS | No. They were removed from the screen. The old components are left as unused files. |
| "Load concept recommendation by default" is cosmetic | No. It is real: it sets `autoPopulate` on `MappingTable`. |
| Dataset can be changed at any time | No. It is locked after the first "Next". |
| Design doc `docs/design/concept-mapping-data-source-redesign-design.md` | The file does not exist in the repo. |

Open ends that the code points to: connect the node to other nodes again, give node sources real rows, and decide how approved mappings reach the run (trap 1) or the `source_to_concept_map` table.
