# White Rabbit and Rabbit in a Hat

> Time in session: 12 minutes

## 1. What it is

- **White Rabbit** is an OHDSI tool. It scans a source database (or CSV files) and writes a **scan report**: an Excel file with tables, columns, types and value counts.
- **Rabbit in a Hat** uses the scan result to draw the mapping from source tables and columns to the OMOP CDM (the common data model that D2E uses).
- In D2E both are **nodes on the ETL flow canvas**. The user scans in a White Rabbit node, connects it to a Rabbit in a Hat node, draws the mapping, and then runs the dataflow to produce OMOP-shaped data.

**The ETL flow canvas in three lines:** It is the React app `plugins/ui/apps/flow/`, shown in the Admin portal as the tab **ETL** (route `etl`, role `SYSTEM_ADMIN`, see `plugins/ui/package.json`). The user drops nodes, connects them, and saves; the whole graph is saved as one JSON. It is the home of `white_rabbit_node`, `rabbit_in_a_hat` and also `concept_mapping_node` (see `06-concept-mapping.md`).

## 2. How it works end to end

```mermaid
sequenceDiagram
    participant UI as flow app (White Rabbit node)
    participant JP as jobplugins
    participant WR as white-rabbit function
    participant PF as Prefect flow white_rabbit_plugin
    participant ST as Storage / files-manager
    participant MAP as mapping app (Rabbit in a Hat node)

    UI->>WR: POST white-rabbit/api/test-connection (list tables)
    UI->>JP: POST jobplugins/white-rabbit/flow-run
    JP->>PF: create flow run
    PF->>PF: run Java whiteRabbit -ini config.ini
    PF->>ST: upload ScanReport.xlsx (storage + files-manager)
    PF->>PF: artifact "<flowRunId>-source-schema" (JSON)
    UI->>JP: GET white-rabbit/results/:id (poll every 3 s)
    UI->>JP: GET perseus/artifacts/:id (on "Apply")
    UI->>MAP: node data: scannedSchema + sourceHandles
    MAP->>UI: onChange(mapping state) -> saved in the graph
```

**Part A: White Rabbit (scan)**

1. The user opens the White Rabbit node drawer and clicks **Scan data**. `ScanDataDialog` opens.
2. The user picks a data type: **CSV files** or **PostgreSQL**.
   - CSV: files are uploaded to storage for this node (`POST jobplugins/dataflow/node/file?nodeId=...`). See `02-supabase-storage.md`.
   - PostgreSQL: the user picks a database and a schema. **Scan tables** calls `POST white-rabbit/api/test-connection`. The `white-rabbit` function reads the table names from `information_schema.tables`.
3. The user selects tables and clicks **Scan**. The UI calls `POST jobplugins/white-rabbit/flow-run` with `options.run_type` = `SCAN_REPORT_DB` or `SCAN_REPORT_FILES`.
4. `WhiteRabbitService.createFlowRun` starts the deployment `white_rabbit_plugin` (flow `white_rabbit_plugin`). See `01-prefect-ui-and-jobs.md` for how a flow run is started.
5. The flow (`white_rabbit_plugin/flow.py`) does this:
   - Starts `Xvfb`, a virtual display. The Java tool uses AWT (a Java window library) and needs a display even without a screen.
   - Makes a private temp folder for this run.
   - `create_white_rabbit_settings` writes `config.ini`. For a database scan it reads the read user and password with `DBDao`.
   - `create_scan_report` runs the Java tool: `<WHITERABBIT_BIN_PATH>/whiteRabbit -ini config.ini`. The result is `ScanReport.xlsx`.
   - `upload_scan_report_to_supabase_storage` uploads the file to storage for the node.
   - `save_scan_report_conversion` saves the file again in files-manager and writes a row in `white_rabbit.scan_conversion`.
   - `process_scan_report` reads the Excel "overview" sheet, builds a JSON with `source_tables` (table name, column list), and stores it as a Prefect markdown artifact with key `<flow_run_id>-source-schema`.
6. `ScanProgressDialog` polls `GET jobplugins/white-rabbit/results/:flowRunId` every 3 seconds and shows the flow state (`FLOW_STATE_MAP`).
7. When the state is `Completed` the user has two buttons:
   - **Save report**: downloads the Excel file with `GET white-rabbit/api/scan-report/result-as-resource/:flowRunId` (the function looks up `scan_conversion` and reads the file from files-manager).
   - **Apply**: see below.

**The "Apply" action (commit `891c7d0ab`)**

The commit put the Apply button back in `ScanProgressDialog.tsx` (`handleApply`). It does this:

1. Calls `GET jobplugins/perseus/artifacts/:flowRunId` (hook `useLazyGetSourceSchemaByFlowRunIdQuery`). `PerseusController` returns the first artifact of the flow run, parsed as JSON.
2. Makes one source handle per table: id `C.1`, `C.2`, ..., label = table name.
3. Writes `sourceHandles`, `scannedSchema` and `scanMetadata` into the drawer form with `onFormDataChange`, then closes the dialog.

The same commit also renamed the button in `ScanDataDialog` from "Apply" to **Scan**, renamed "Scan Data" to **Scan data** in the drawer, and resets the failed state when the user clicks Back. It changed only UI files (6 files in `plugins/ui/apps/flow/`).

**Part B: Rabbit in a Hat (mapping)**

1. It is **not** the OHDSI Java desktop tool. It is a D2E React app: `plugins/ui/apps/mapping/`, built with `reactflow`.
2. `DataMappingDrawer.tsx` embeds it with `<PluginRenderer path="/mapping/module.js" ... />`. The drawer looks for a connected `white_rabbit_node` and passes it as `sourceNode`. It also passes the saved mapping (`node.data.data`), `nodeId` and an `onChange` callback.
3. `MappingLayout.tsx` decides what to show: if the saved mapping has edges it loads it; else it takes `scannedSchema` and `sourceHandles` from `sourceNode`; else it resets.
4. **Source schema** = the White Rabbit node data (which came from the Prefect artifact). **CDM schema** = `GET backend/api/get_cdm_versions` and `GET backend/api/get_cdm_schema?cdm_version=...`. These are served by the `perseus` function from CSV files in `plugins/functions/perseus/src/model/sources/CDM/`.
5. The user links tables on the table page, then opens a table pair and links fields on the field page. A field can also have a constant value, a SQL transformation or a lookup (`GET backend/api/lookups`, `GET backend/api/lookup/sql`).
6. **Saving:** on every state change `TableMapLayout` and `FieldMapLayout` call `pluginMetadata.data.onChange(state)`. The drawer keeps this in its form. When the drawer closes, `handleOk` writes it into the node (`setNode`) and marks the dataflow as draft. When the user saves the dataflow, the mapping is stored inside the graph JSON, under the node's `data.data`.
7. **Export options:**
   - Menu **Save Mapping**: downloads the app state as a JSON file (default name `scan-report.json`). **Open Mapping** loads such a file back. This is a browser download, not a server save.
   - Button **Report** on the field page: sends `run_type: GENERATE_ETL_REPORT` to the same Prefect flow. The flow runs the Java tool `rabbitInAHat --generateWordReport`, stores the Word file as a base64 artifact, and the UI downloads it from `GET jobplugins/white-rabbit/etl-report/:flowRunId` as `etl-mapping.docx`.
   - Menu **Suggest Mapping**: calls `POST data-mapping/`. The `data-mapping` function asks an LLM (AI model) to propose table and column links. The menu item is shown only when the flag `mappingSuggestion` is true (set in the `data` of the ETL entry in `plugins/ui/package.json`).

**Part C: What happens when the dataflow runs**

The dataflow run uses `plugins/flows/data_transformation/dataflow_ui_plugin/nodes.py`:

- `WhiteRabbitNode.task` does **not** scan again. It only returns `scanMetadata` (data type, database code, schema name or file name, delimiter) plus the node id.
- `DataMappingNode.__init__` validates the mapping with the pydantic model `DataMappingType` (`table`, `field`, `fieldMap`). A bad mapping fails here.
- `DataMappingNode.task` builds one query per target table with `ibis` (a Python query library): mapped columns, constant columns, `NULL` for unmapped columns, and `UNION ALL` when several source tables map to one target. It prints the SQL to the flow log.
- The node result is a dict `{target_table_name: DataFrame}`. A later node (for example a database writer) must store it.

## 3. Demo steps

About 9 minutes of clicking. Start the scan early, it takes time.

1. Open the portal, go to Admin, open the **ETL** tab. Point at: this is the `flow` app.
2. Create a new dataflow. Add a node, pick **White Rabbit**. Point at the tag "Experimental" (`NodeChoiceMap` in `NodeTypes/index.ts`).
3. Open the node drawer. Click **Scan data**. Pick **PostgreSQL**, choose a database and a schema, click **Scan tables**. Point at: this call goes to the `white-rabbit` function, not to Prefect.
4. Tick two or three tables. Click **Scan**. Point at the progress dialog and say it polls the flow state.
5. While it runs, open the Jobs tab or Prefect UI (see `01-prefect-ui-and-jobs.md`). Show the run "Run white rabbit" and the tasks `create_white_rabbit_settings`, `create_scan_report`, `process_scan_report`. Open the artifact `...-source-schema`.
6. Back in the dialog: click **Save report** (Excel download), then **Apply**. Point at the source tables that now show in the drawer.
7. Click the drawer footer **Apply**. Say: there are two "Apply" buttons, see traps.
8. Add a **Rabbit in a Hat** node. Connect White Rabbit -> Rabbit in a Hat. Open its drawer.
9. Pick a CDM version on the right. Link one source table to `person`. Open the link, link two fields. Show the transformation dialog on a target field.
10. Click **Report** (Word export) and show menu **Save Mapping** (JSON export).
11. Close the drawer, save the dataflow. Say: the mapping is now inside the graph JSON in table `Graph`.

## 4. Code map

### 4.1 White Rabbit

| Path | What it does |
|---|---|
| `plugins/ui/apps/flow/src/features/flow/containers/Node/NodeTypes/WhiteRabbitNode/WhiteRabbitDrawer.tsx` | Node drawer. Shows "Scan data" or the list of source tables. Opens both dialogs. |
| `plugins/ui/apps/flow/src/components/Dialog/ScanDataDialog/ScanDataDialog.tsx` | Dialog 1: data type, CSV upload or database + schema, table selection, **Scan**. |
| `plugins/ui/apps/flow/src/components/Dialog/ScanProgressDialog/ScanProgressDialog.tsx` | Dialog 2: polling, **Save report**, **Apply** (`handleApply`). |
| `plugins/ui/apps/flow/src/features/flow/slices/dataflow-slice.ts` | RTK Query endpoints `createDBScanReport`, `createScanReport`, `getFlowRunStatus`, `getSourceSchemaByFlowRunId`. Base path `jobplugins/`. |
| `plugins/ui/apps/flow/src/features/flow/slices/white-rabbit-slice.ts` | `testDBConnection`, `getScanReport`. Base path `white-rabbit/api/`. |
| `plugins/functions/jobplugins/src/controllers/WhiteRabbitController.ts` | Routes under `/jobplugins/white-rabbit`: `POST /flow-run`, `GET /results/:flowRunId`, `GET /artifacts/:flowRunId`, `GET /etl-report/:flowRunId`. |
| `plugins/functions/jobplugins/src/services/WhiteRabbitService.ts` | `createFlowRun` starts the Prefect deployment. |
| `plugins/functions/jobplugins/src/controllers/PerseusController.ts` | `GET /jobplugins/perseus/artifacts/:flowRunId`: returns the source schema artifact as JSON. |
| `plugins/functions/white-rabbit/src/test-connection/test-connection.service.ts` | Lists tables of a schema with the read credentials of the database. |
| `plugins/functions/white-rabbit/src/scan-data/scan-data.router.ts`, `scan-data.service.ts` | `GET /scan-report/result/:id`, `GET /scan-report/result-as-resource/:id`, `POST /scan-report/conversion`. Reads and writes `white_rabbit.scan_conversion`. |
| `plugins/functions/white-rabbit-init/src/db/migrations/20250401000000_create_scan_conversion.ts` | Creates `white_rabbit.scan_conversion`. |
| `plugins/flows/data_transformation/white_rabbit_plugin/flow.py` | Flow `white_rabbit_plugin`, `scan_report_flow`, `generate_etl_report_flow`. |
| `plugins/flows/data_transformation/white_rabbit_plugin/tasks.py` | Tasks: config.ini, run Java tool, upload, save conversion, Word report. |
| `plugins/flows/data_transformation/white_rabbit_plugin/data_mapping_tasks.py` | `process_scan_report`: Excel -> JSON -> Prefect artifact. Type mapping to PostgreSQL types. |
| `plugins/flows/data_transformation/white_rabbit_plugin/types.py` | `WhiteRabbitRunType`, request models, `INISettings`, `WHITERABBIT_BIN_PATH`. |
| `services/alp-dataflow-gen-worker/Dockerfile` | Copies the Java tool: `COPY --from=whiterabbit_base /dist .../white_rabbit_plugin/dist` from image `ghcr.io/data2evidence/whiterabbit:master`. Installs `xvfb`. |

### 4.2 Rabbit in a Hat

| Path | What it does |
|---|---|
| `plugins/ui/apps/flow/src/features/flow/containers/Node/NodeTypes/DataMappingNode/DataMappingDrawer.tsx` | Embeds the mapping app with `PluginRenderer`. Finds the White Rabbit source node. Saves on close. |
| `plugins/ui/apps/mapping/src/module.ts`, `App.tsx` | Entry of the embedded app. `pluginMetadata.data` holds `data`, `sourceNode`, `nodeId`, `onChange`. |
| `plugins/ui/apps/mapping/src/MappingLayout.tsx` | Loads saved mapping or the scanned schema. Switches table page / field page. |
| `plugins/ui/apps/mapping/src/Table/TableMapLayout.tsx`, `Field/FieldMapLayout.tsx` | The two mapping pages. Both call `onChange(state)`. Field page has the **Report** button. |
| `plugins/ui/apps/mapping/src/Nodes/TableTargetNode.tsx` | CDM version selector and CDM table list. |
| `plugins/ui/apps/mapping/src/axios/backend.ts`, `white-rabbit.ts`, `data-mapping.ts` | API clients: `backend/api/`, `jobplugins/white-rabbit/`, `data-mapping/`. |
| `plugins/ui/apps/mapping/src/contexts/AppContext.tsx`, `persisted-reducer.ts` | App state. Copied to `sessionStorage` under key `d2e_mapping_app`. |
| `plugins/ui/apps/mapping/src/components/SaveMappingDialog/SaveMappingDialog.tsx`, `MappingFileDialogController.tsx` | JSON export and import of the mapping. |
| `plugins/ui/apps/mapping/src/components/MenuButton/MenuButton.tsx` | Menu: New, Open, Save, vocabulary search, Suggest Mapping, Delete All. |
| `plugins/ui/apps/mapping/src/utils/etl-transformer.ts` | `transformEtlModel`: turns the app state into the model that the Java `rabbitInAHat` tool reads for the Word report. |
| `plugins/functions/perseus/src/cdm-schema/`, `lookup/` | Function served at `/backend/api`: CDM versions, CDM schema, lookups. |
| `plugins/functions/perseus-init/src/db/migrations/20250226090509_create_tables.ts` | Creates `perseus.etl_mappings` and `perseus.user_defined_lookups`. |
| `plugins/functions/data-mapping/src/data-mapping/services.ts` | `getDataMapping`: LLM call for "Suggest Mapping". Needs `AI_MODEL` and an API key (see its `README.md`). Not needed for the normal flow. |
| `plugins/flows/data_transformation/dataflow_ui_plugin/nodes.py` | Run time: `WhiteRabbitNode`, `DataMappingNode`. |
| `plugins/flows/data_transformation/dataflow_ui_plugin/types.py` | `DataMappingType` and the handle models that validate the saved mapping. |
| `plugins/flows/data_transformation/dataflow_ui_plugin/nodeutils/querygenerator.py` | Applies the field transformations (visual functions or manual SQL). |

### 4.3 Shared canvas code

| Path | What it does |
|---|---|
| `plugins/ui/apps/flow/README.md` | How to run the flow app locally. |
| `plugins/ui/apps/flow/src/features/flow/containers/Node/NodeTypes/index.ts` | `NODE_TYPES` (type -> component) and `NodeChoiceMap` (title, tag, default data). |
| `plugins/ui/apps/flow/src/features/flow/containers/Node/NodeDrawer/NodeDrawer.tsx` | Common drawer with the footer **Apply** button (`onOk`). |
| `plugins/functions/jobplugins/src/controllers/DataTransformationController.ts` | Dataflow save / run routes and node file routes (`/node/file`, `/node/file/list`). |
| `plugins/functions/jobplugins/src/entities/canvas.ts`, `graph.ts` | Entities `Canvas` (one dataflow) and `Graph` (one revision, column `flow` is `jsonb`). |
| `plugins/functions/jobplugins/index.ts` | Mounts `/jobplugins/white-rabbit` and `/jobplugins/perseus`. |
| `plugins/functions/package.json` | Function registration, env (`PG_SCHEMA`), scopes `whiteRabbit.read`, `whiteRabbit.post`, `perseus.read`. |

## 5. Where the data is stored

| Data | Place |
|---|---|
| Scan result used by the UI (tables, columns) | Prefect markdown artifact, key `<flow_run_id>-source-schema`. After **Apply** it is copied into the node data (`scannedSchema`, `sourceHandles`). |
| `ScanReport.xlsx`, copy 1 | Storage, under the node id (see `02-supabase-storage.md`). Same place as uploaded CSV files. |
| `ScanReport.xlsx`, copy 2 | files-manager, with a row in `white_rabbit.scan_conversion` (`id` = flow run id, `username`, `file_name`, `file_id`). **Save report** reads this copy. |
| The mapping (table links, field links, transformations) | Inside the node, `data.data`, in table `Graph` column `flow` (schema `jobplugins`). One row per saved revision. |
| Mapping while the user edits | Browser `sessionStorage`, key `d2e_mapping_app`. |
| Word ETL report | Prefect markdown artifact, key `<flow_run_id>-word-report`, base64 text. |
| CDM schemas and standard lookups | Files in the repo: `plugins/functions/perseus/src/model/`. |
| User lookups | Table `perseus.user_defined_lookups` (read by `lookup.service.ts`). |
| `perseus.etl_mappings` | Created by the migration. No code in `perseus`, `jobplugins` or the flows reads or writes it. |

## 6. Run and debug locally

- **Flow app with hot reload:** follow `plugins/ui/apps/flow/README.md` (`npm run dev` in `plugins/ui/apps/flow/`, then override the `flow` module in the single-spa devtools).
- **Mapping app alone:** `plugins/ui/apps/mapping/package.json` has the script `start` (vite). Its `README.md` says `yarn dev`, but that script does not exist. Standalone mode uses mock metadata from `src/main.tsx`.
- **Rebuild UI for the stack:** `plugins/ui/package.json` has the script `flow` (builds the flow app). For all apps there is `build-all`.
- **Logs:** root `package.json` has `npm run logs`. The functions (`jobplugins`, `white-rabbit`, `perseus`) log in the trex container. The flow logs are in Prefect and in the worker (compose service `alp-dataflow-gen-worker`).
- **Flow log tips:** `create_scan_report` writes the Java output to the task log. `DataMappingNode` prints the generated SQL for every target table.
- **Common errors:**
  - Scan fails with `Unsupported database dialect`: only PostgreSQL is supported (`INISettings.data_type_source` in `types.py`).
  - `File ... ScanReport.xlsx does not exist`: the Java tool failed. Read the Java log lines above it.
  - `No read credentials found for databaseCode`: the database has no credential with user scope `Read` (`test-connection.service.ts`).
  - Apply does nothing: the browser console shows `Error creating source schema`. Check that the flow run still has its artifact.
  - Java tool not found: the worker image was built without the `whiterabbit_base` stage, or `D2E_FLOWS_CACHE` points to another folder.

## 7. Traps for new developers

1. **Rabbit in a Hat is a React app, not the Java tool.** Only the Word report uses the Java `rabbitInAHat` binary (`tasks.py`, `generate_etl_word_document`).
2. **Two "Apply" buttons.** Apply in `ScanProgressDialog` only fills the drawer form. The user must also click the drawer footer Apply (`handleOk` in `WhiteRabbitDrawer.tsx`) and then save the dataflow. Closing the drawer with X drops the scan result (`onClose={onClose}`).
3. **No rescan button.** The drawer shows "Scan data" only when `sourceHandles` is empty (`WhiteRabbitDrawer.tsx`). After Apply, the user must add a new node to scan again.
4. **The source schema travels as a Prefect artifact.** `PerseusController` takes `result[0]` of the run's artifacts. If the Prefect history is cleaned before the user clicks Apply, the scan result is gone. After Apply it is safe in the graph.
5. **The scan report is saved twice.** Storage and files-manager + `scan_conversion`. The second path has "Todo: Remove" comments in `flow.py`, `tasks.py` and `types.py`, but **Save report** still depends on it.
6. **The name "perseus" is history.** The function is served at `/backend/api`, the jobplugins route is `/jobplugins/perseus`. `internal/docs/5-perseus/README.md` describes an older design and a script `yarn start:perseus` that is not in root `package.json`.
7. **Scan dialogs exist twice.** `plugins/ui/apps/flow/src/components/Dialog/Scan*Dialog/` and `plugins/ui/apps/mapping/src/components/Scan*Dialog/`. Commit `891c7d0ab` changed only the flow copy. In the mapping copy, `createDBScanReport` (`axios/white-rabbit.ts`) puts `node_id` outside `options.data`, but the flow model `WhiteRabbitDataType` needs it inside. This looks like a bug; not confirmed by running it.
8. **The dataflow run does not rescan.** It reads the source again by table name (`nodes.py`, `_load_source_table`). If the source schema changed after the scan, the run fails or gives wrong columns.
9. **Lookups are saved but not used at run time.** `lookupName` and `lookupSql` are in `types.py`, but no flow code reads them. Field functions and manual SQL are used (`querygenerator.py`).
10. **Delimiter.** The dialog offers five delimiters, but `types.py` has the comment that only `,` is supported for CSV scans.
11. **`sessionStorage` can show old state.** The mapping app restores `d2e_mapping_app` on start (`persisted-reducer.ts`). `MappingLayout` then loads or resets, but keep this in mind when the UI shows a mapping you did not expect.
12. **`data-mapping` is not the mapping backend.** It is only the LLM suggestion service.

## 8. Good first tasks

Suggestions from reading the code, not existing tickets.

1. Remove the double save of the scan report: let **Save report** download from storage, then delete `save_scan_report_conversion` and the "Todo: Remove" code.
2. Share one copy of `ScanDataDialog` and `ScanProgressDialog` between the `flow` and `mapping` apps, or remove the copy that is not needed.
3. Add a "Scan again" action to `WhiteRabbitDrawer.tsx`.
4. Write `plugins/flows/data_transformation/white_rabbit_plugin/README.md` (the file is empty) and fix `plugins/ui/apps/mapping/README.md` (`yarn dev`, CSV notes).
5. Decide what to do with `perseus.etl_mappings` (unused) and with the unused lookup fields at run time. Add a unit test for `process_scan_report` type conversion; no test for this plugin was found.
