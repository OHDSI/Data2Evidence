import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { stub } from "@std/testing/mock";
import {
  createMockRequest,
  createMockResponse,
} from "../../_shared/testing/http-doubles.ts";
import { findHandlerChain } from "../../_shared/testing/router-helpers.ts";
import {
  DATAMART_CASES,
  type DatamartCaseRow,
} from "../../_shared/testing/webapi-datamart-cases.ts";
import { PortalServerAPI } from "../src/api/PortalServerAPI.ts";
import { CachedbController } from "../src/controllers/CachedbController.ts";
import { CachedbService } from "../src/services/CachedbService.ts";

const AUTH = { authorization: "Bearer test-token" };

// The portal's dataset response renames every "dataset" key to "study", so the
// parent arrives as sourceStudyId. This mirrors that rename for the fixtures.
function portalResponse(row: DatamartCaseRow) {
  return {
    id: row.id,
    type: row.type,
    sourceStudyId: row.sourceDatasetId,
    databaseCode: "demo_database",
    cacheId: `cache_${row.id.replaceAll("-", "_")}`,
    schemaName: `${row.id}_cdm`,
    resultsSchemaName: "demo_results",
    vocabSchemaName: `${row.id}_cdm`,
  };
}

const WEBAPI_PARENT = DATAMART_CASES.find((c) => c.isDatamart)!.parent!;
const DATAMART = DATAMART_CASES.find((c) => c.isDatamart)!.dataset;
const PLAIN_OMOP: DatamartCaseRow = { id: "plain-omop", type: "omop", sourceDatasetId: null };

const ROWS = new Map<string, DatamartCaseRow>(
  [
    ...DATAMART_CASES.flatMap((c) => (c.parent ? [c.dataset, c.parent] : [c.dataset])),
    PLAIN_OMOP,
  ].map((row) => [row.id, row]),
);

async function postCreateFile(body: Record<string, unknown>) {
  const datasetStub = stub(
    PortalServerAPI.prototype,
    "getDataset",
    (id: string) => Promise.resolve(portalResponse(ROWS.get(id)!)),
  );
  // deno-lint-ignore no-explicit-any
  let dto: any;
  const serviceStub = stub(
    CachedbService.prototype,
    "createCachedbFileFlowRun",
    // deno-lint-ignore no-explicit-any
    (d: any) => {
      dto = d;
      return Promise.resolve({ flowRunId: "run-1" });
    },
  );
  try {
    const req = createMockRequest({ body, headers: AUTH });
    const { res, captured } = createMockResponse();
    for (const handler of findHandlerChain(new CachedbController().router, "post", "/create-file")) {
      await handler(req, res, () => {});
    }
    return { captured, dto, flowStarted: serviceStub.calls.length === 1 };
  } finally {
    datasetStub.restore();
    serviceStub.restore();
  }
}

for (const c of DATAMART_CASES.filter((c) => c.parent)) {
  Deno.test(`create-file results structure-only follows the shared data mart cases: ${c.name}`, async () => {
    const { dto } = await postCreateFile({ datasetId: c.parent!.id, cacheDatasetId: c.dataset.id });
    assertEquals(dto.resultsStructureOnly, c.isDatamart);
  });
}

Deno.test("create-file builds a WebAPI data mart's results schema structure-only", async () => {
  const { dto, captured } = await postCreateFile({ datasetId: WEBAPI_PARENT.id, cacheDatasetId: DATAMART.id });
  assertEquals(captured.statusCode, null);
  assertEquals(dto.resultsStructureOnly, true);
  // Read side stays the parent; the write target is the data mart.
  assertEquals(dto.schemaName, portalResponse(WEBAPI_PARENT).schemaName);
  assertEquals(dto.snapshotSchemaName, portalResponse(DATAMART).schemaName);
});

Deno.test("create-file without cacheDatasetId copies the results as before", async () => {
  const { dto } = await postCreateFile({ datasetId: PLAIN_OMOP.id });
  assertEquals(dto.resultsStructureOnly, false);
});

Deno.test("create-file with cacheDatasetId equal to the dataset's own id copies the results as before", async () => {
  const { dto } = await postCreateFile({ datasetId: WEBAPI_PARENT.id, cacheDatasetId: WEBAPI_PARENT.id });
  assertEquals(dto.resultsStructureOnly, false);
});

Deno.test("create-file never copies results onto a data mart, even when it is named as its own source", async () => {
  const { dto } = await postCreateFile({ datasetId: DATAMART.id, cacheDatasetId: DATAMART.id });
  assertEquals(dto.resultsStructureOnly, true);
});

Deno.test("create-file for the portal's own WebAPI refresh-cache call copies the results as before", async () => {
  const { dto, flowStarted } = await postCreateFile({ datasetId: WEBAPI_PARENT.id, cacheId: "_pinned_cache" });
  assertEquals(flowStarted, true);
  assertEquals(dto.resultsStructureOnly, false);
  assertEquals(dto.cacheId, "_pinned_cache");
});

for (const row of [DATAMART, DATAMART_CASES.find((c) => c.isDatamart && !c.parent)!.dataset]) {
  Deno.test(`create-file refuses a dataset with a source dataset when no cacheDatasetId is sent (${row.id})`, async () => {
    const { captured, flowStarted } = await postCreateFile({ datasetId: row.id, cacheId: "_pinned_cache" });
    assertEquals(captured.statusCode, 400);
    assertEquals(flowStarted, false);
  });
}

const SHAPE_MESSAGE = "snapshotCopyConfig.tableConfig must be a list of { tableName, columnsToBeCopied }";
for (const [config, message] of [
  [{ patients_to_be_copied: [1, 2] }, "snapshotCopyConfig.patients_to_be_copied is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  [{ table_config: [] }, "snapshotCopyConfig.table_config is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  [{ tableConfig: [], somethingElse: 1 }, "snapshotCopyConfig.somethingElse is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  [{ cohortDefinitionId: 12 }, "snapshotCopyConfig.cohortDefinitionId is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  [{ cohortDefinitionId: null }, "snapshotCopyConfig.cohortDefinitionId is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  [["tableConfig"], "snapshotCopyConfig must be an object"],
  ["not an object", "snapshotCopyConfig must be an object"],
  [{ tableConfig: { tableName: "person" } }, SHAPE_MESSAGE],
  [{ tableConfig: [{ tableName: "person" }] }, SHAPE_MESSAGE],
  [{ patientsToBeCopied: ["a", "b"] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [null] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [true] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [false] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: ["1e3"] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: ["0x10"] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [" "] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [""] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [[]] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [1.5] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ tableConfig: [] }, "snapshotCopyConfig.tableConfig must not be empty. Omit it to copy every table"],
  [{ patientsToBeCopied: [] }, "snapshotCopyConfig.patientsToBeCopied must not be empty. Omit it to copy every patient"],
  [{ patientsToBeCopied: [1e21] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ patientsToBeCopied: [2 ** 53] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  [{ tableConfig: [{ tableName: "person", columnsToBeCopied: [] }] }, "snapshotCopyConfig.tableConfig columnsToBeCopied must not be empty. Omit the table to skip it, or list its columns"],
  [{ timestamp: "not-a-date" }, "snapshotCopyConfig.timestamp must be a date such as 2010-01-01 23:59:59"],
  [{ timestamp: 20200101 }, "snapshotCopyConfig.timestamp must be a string"],
  [{ tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["person_id"] }], timestamp: "2020-01-01" }, "snapshotCopyConfig.tableConfig: condition_occurrence must include condition_start_datetime when a date filter is set"],
] as const) {
  Deno.test(`create-file refuses a snapshot config of a WebAPI data mart that the flow would drop or fail on: ${JSON.stringify(config)}`, async () => {
    const { captured, flowStarted } = await postCreateFile({
      datasetId: WEBAPI_PARENT.id,
      cacheDatasetId: DATAMART.id,
      snapshotCopyConfig: config,
    });
    assertEquals(captured.statusCode, 400);
    assertEquals(captured.body, { message });
    assertEquals(flowStarted, false);
  });
}

const TABLE_CONFIG = [{ tableName: "person", columnsToBeCopied: ["person_id"] }];
for (const config of [
  {},
  { tableConfig: TABLE_CONFIG },
  { patientsToBeCopied: [1, 2] },
  { patientsToBeCopied: [-1, "5"] },
  { timestamp: "2020-01-01 23:59:59" },
  { patientsToBeCopied: [1, 2], timestamp: "2020-01-01 23:59:59" },
  { tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["*"] }], patientsToBeCopied: [1], timestamp: "2020-01-01" },
  { tableConfig: TABLE_CONFIG, patientsToBeCopied: [1, 2], timestamp: "2020-01-01 23:59:59" },
]) {
  Deno.test(`create-file accepts the table, patient and date filters for a WebAPI data mart, alone or combined: ${JSON.stringify(config)}`, async () => {
    const { dto, captured } = await postCreateFile({
      datasetId: WEBAPI_PARENT.id,
      cacheDatasetId: DATAMART.id,
      snapshotCopyConfig: config,
    });
    assertEquals(captured.statusCode, null);
    assertEquals(dto.resultsStructureOnly, true);
    assertEquals(dto.snapshotCopyConfig, config);
  });
}

Deno.test("create-file keeps accepting patient filters for a child of a non-WebAPI dataset", async () => {
  const legacy = DATAMART_CASES.find((c) => c.parent && !c.isDatamart)!;
  const { dto } = await postCreateFile({
    datasetId: legacy.parent!.id,
    cacheDatasetId: legacy.dataset.id,
    snapshotCopyConfig: { patientsToBeCopied: [1] },
  });
  assertEquals(dto.resultsStructureOnly, false);
  assertEquals(dto.snapshotCopyConfig, { patientsToBeCopied: [1] });
});
