import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import {
  createMockRequest,
  createMockResponse,
} from "../../_shared/testing/http-doubles.ts";
import { findHandler } from "../../_shared/testing/router-helpers.ts";
import { DatasetRouter } from "../router.ts";
import { getDatamartCreationError } from "../utils.ts";
import { getSnapshotConfigError } from "../../_shared/webapi-datamart-config.ts";
import { AnalyticsSvcAPI } from "../api/AnalyticsSvcAPI.ts";
import { DbCredentialsAPI } from "../api/DbCredentialsAPI.ts";
import { FhirGatewayAPI } from "../api/FhirGatewayAPI.ts";
import { JobPluginsAPI } from "../api/JobpluginsAPI.ts";
import { PortalAPI } from "../api/PortalAPI.ts";

const METADATA_PATH = "/cdm-schema/snapshot/metadata";
const COHORTS_PATH = "/cohorts";
const AUTH = { authorization: "Bearer test-token" };

function handlerFor(method: string, path: string) {
  return findHandler(new DatasetRouter().router, method, path);
}

// Guards the test harness itself. Every API-client constructor throws
// "No url is set for X" when its SERVICE_ROUTES key is absent, and the router's
// handlers swallow that throw into a generic 500 — which would make the
// error-handling tests below pass for entirely the wrong reason.
Deno.test("_setup SERVICE_ROUTES satisfies every API client the router constructs", () => {
  new AnalyticsSvcAPI("Bearer t");
  new PortalAPI("Bearer t");
  new JobPluginsAPI("Bearer t");
  new FhirGatewayAPI("Bearer t");
  new DbCredentialsAPI("Bearer t");
});

Deno.test("metadata endpoint returns 400 when datasetId is missing", async () => {
  const req = createMockRequest({ query: {}, headers: AUTH });
  const { res, captured } = createMockResponse();

  await handlerFor("get", METADATA_PATH)(req, res);

  assertEquals(captured.statusCode, 400);
  assertEquals(captured.body, "datasetId is required");
});

Deno.test("metadata endpoint returns 400 when datasetId is repeated in the query string", async () => {
  // Express parses ?datasetId=a&datasetId=b into an array, not a string.
  const req = createMockRequest({
    query: { datasetId: ["a", "b"] },
    headers: AUTH,
  });
  const { res, captured } = createMockResponse();

  await handlerFor("get", METADATA_PATH)(req, res);

  assertEquals(captured.statusCode, 400);
  assertEquals(captured.body, "datasetId query param is invalid");
});

Deno.test("metadata endpoint returns 200 with the metadata payload", async () => {
  const apiStub = stub(
    AnalyticsSvcAPI.prototype,
    "getCdmSchemaSnapshotMetadata",
    (datasetId: string) => {
      // Proves the handler forwarded the query param rather than the test
      // merely reaching some other 200 path.
      assertEquals(datasetId, "dataset-1");
      return Promise.resolve({ cdmVersion: "5.4" });
    },
  );

  try {
    const req = createMockRequest({
      query: { datasetId: "dataset-1" },
      headers: AUTH,
    });
    const { res, captured } = createMockResponse();

    await handlerFor("get", METADATA_PATH)(req, res);

    assertEquals(apiStub.calls.length, 1);
    assertEquals(captured.statusCode, 200);
    assertEquals(captured.jsonCalled, true);
    assertEquals(captured.body, { cdmVersion: "5.4" });
  } finally {
    apiStub.restore();
  }
});

Deno.test("metadata endpoint returns 500 when the analytics call fails", async () => {
  const apiStub = stub(
    AnalyticsSvcAPI.prototype,
    "getCdmSchemaSnapshotMetadata",
    () => Promise.reject(new Error("analytics down")),
  );

  try {
    const req = createMockRequest({
      query: { datasetId: "dataset-1" },
      headers: AUTH,
    });
    const { res, captured } = createMockResponse();

    await handlerFor("get", METADATA_PATH)(req, res);

    assertEquals(apiStub.calls.length, 1);
    assertEquals(captured.statusCode, 500);
    assertEquals(captured.body, "Error when getting CDM schema snapshot metadata");
  } finally {
    apiStub.restore();
  }
});

for (const [status, data, expectedStatus] of [
  [400, { code: "NO_CDM", message: "untrusted message" }, 400],
  [400, "<html>Bad Request</html>", 400],
  [400, { code: "OTHER" }, 400],
  [403, { code: "NO_CDM" }, 403],
  [500, { code: "NO_CDM" }, 500],
] as const) {
  Deno.test(`metadata handles analytics ${status} with ${JSON.stringify(data)}`, async () => {
    const apiStub = stub(
      AnalyticsSvcAPI.prototype,
      "getCdmSchemaSnapshotMetadata",
      () => Promise.reject({ status, response: { data } }),
    );

    try {
      const req = createMockRequest({ query: { datasetId: "no-cdm" }, headers: AUTH });
      const { res, captured } = createMockResponse();

      await handlerFor("get", METADATA_PATH)(req, res);

      assertEquals(captured.statusCode, expectedStatus);
      const isNoCdm = status === 400 &&
        typeof data === "object" && data.code === "NO_CDM";
      assertEquals(
        captured.body,
        isNoCdm
          ? "This dataset has no CDM."
          : expectedStatus < 500
          ? "Request rejected by analytics-svc"
          : "Error when getting CDM schema snapshot metadata",
      );
    } finally {
      apiStub.restore();
    }
  });
}

// The auth case. Documents a real gap: AnalyticsSvcAPI's constructor throws on
// a missing token, and in the metadata handler it is constructed OUTSIDE the
// try block (router.ts:64, try opens at :66), so the rejection escapes the
// handler to Express rather than becoming a clean 4xx response.
Deno.test("metadata endpoint rejects instead of returning 401 when the auth header is absent", async () => {
  const req = createMockRequest({ query: { datasetId: "dataset-1" }, headers: {} });
  const { res, captured } = createMockResponse();

  await assertRejects(
    () => Promise.resolve(handlerFor("get", METADATA_PATH)(req, res)),
    Error,
    "No token passed for Analytics API!",
  );

  // Nothing was ever written to the response.
  assertEquals(captured.statusCode, null);
  assertEquals(captured.jsonCalled, false);
  assertEquals(captured.sendCalled, false);
});

// Contrast with the metadata route: /cohorts constructs the same client INSIDE
// its try block (router.ts:93), so the identical input is reported as a 500
// instead of escaping. Two routes on the same router, two different failure
// modes for a missing Authorization header. Characterized, not endorsed.
Deno.test("cohorts endpoint reports a missing Authorization header as 500, not 401", async () => {
  const req = createMockRequest({ query: { datasetId: "dataset-1" }, headers: {} });
  const { res, captured } = createMockResponse();

  await handlerFor("get", COHORTS_PATH)(req, res);

  assertEquals(captured.statusCode, 500);
  assertEquals(captured.body, "Error when getting cohorts");
});

const CREATE_PATH = "/";
const SNAPSHOT_PATH = "/snapshot";

async function postCreate(body: Record<string, unknown>) {
  const hasDatasetStub = stub(PortalAPI.prototype, "hasDataset", () => Promise.resolve(false));
  let createInput: unknown;
  const createStub = stub(PortalAPI.prototype, "createDataset", (input) => {
    createInput = input;
    return Promise.resolve({ id: "new-id" });
  });
  try {
    const req = createMockRequest({
      body: { tokenStudyCode: "TOKEN_1", schemaOption: "existing_cdm", ...body },
      headers: AUTH,
    });
    const { res, captured } = createMockResponse();
    await handlerFor("post", CREATE_PATH)(req, res);
    return { captured, createCalls: createStub.calls.length, createInput };
  } finally {
    hasDatasetStub.restore();
    createStub.restore();
  }
}

async function postCreateCdm(body: Record<string, unknown>) {
  const hasDatasetStub = stub(PortalAPI.prototype, "hasDataset", () => Promise.resolve(false));
  const createStub = stub(PortalAPI.prototype, "createDataset", () => Promise.resolve({ id: "new-id" }));
  const getDatasetStub = stub(PortalAPI.prototype, "getDataset", () =>
    Promise.resolve({ cacheId: "cache-1" } as never));
  const flowRunStub = stub(JobPluginsAPI.prototype, "createDatamodelFlowRun", () =>
    Promise.resolve("flow-run-1" as never));
  try {
    const req = createMockRequest({
      body: {
        tokenStudyCode: "TOKEN_1",
        schemaOption: "create_cdm",
        schemaName: "CDM_TOKEN1_1",
        type: "hana__omop",
        dialect: "hana",
        databaseCode: "demo_database_hana",
        dataModel: "omop5-3",
        plugin: "hana_load_plugin",
        resultsSchemaValue: "cdmtoken1",
        ...body,
      },
      headers: AUTH,
    });
    const { res, captured } = createMockResponse();
    await handlerFor("post", CREATE_PATH)(req, res);
    const flowOptions = (flowRunStub.calls[0]?.args[0] as {
      options: { options: Record<string, unknown> };
    })?.options.options;
    return { captured, flowOptions };
  } finally {
    hasDatasetStub.restore();
    createStub.restore();
    getDatasetStub.restore();
    flowRunStub.restore();
  }
}

Deno.test("create passes loadCsvs to the datamodel flow as load_csvs", async () => {
  const { captured, flowOptions } = await postCreateCdm({ loadCsvs: true });

  assertEquals(captured.statusCode, 200);
  assertEquals(flowOptions?.load_csvs, true);
});

Deno.test("create omits load_csvs when loadCsvs is not sent", async () => {
  const { captured, flowOptions } = await postCreateCdm({});

  assertEquals(captured.statusCode, 200);
  assertEquals(flowOptions !== undefined, true);
  assertEquals("load_csvs" in flowOptions!, false);
});

Deno.test("create omits load_csvs when loadCsvs is not a boolean", async () => {
  const { captured, flowOptions } = await postCreateCdm({ loadCsvs: "true" });

  assertEquals(captured.statusCode, 200);
  assertEquals("load_csvs" in flowOptions!, false);
});

Deno.test("create accepts a metadata-only No CDM dataset", async () => {
  const { captured, createCalls, createInput } = await postCreate({
    schemaOption: "no_cdm",
    tenantId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    detail: { name: "External results" },
    visibilityStatus: "HIDDEN",
    dashboards: [],
    attributes: [],
    tags: [],
  });

  assertEquals(captured.statusCode, 200);
  assertEquals(createCalls, 1);
  assertEquals(createInput, {
    id: (createInput as { id: string }).id,
    type: undefined,
    tokenDatasetCode: "TOKEN_1",
    schemaOption: "no_cdm",
    dialect: null,
    databaseCode: null,
    schemaName: null,
    vocabSchemaName: null,
    resultsSchemaName: null,
    dataModel: null,
    plugin: null,
    tenantId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    paConfigId: null,
    visibilityStatus: "HIDDEN",
    detail: { name: "External results" },
    dashboards: [],
    attributes: [],
    tags: [],
    fhirDatasetId: undefined,
  });
});

Deno.test("create rejects a request for a cache dataset", async () => {
  const { captured, createCalls } = await postCreate({
    type: "source",
    dataModel: "omop5-4",
    webApiManaged: false,
    cacheDatasetName: "Demo Cache",
    cacheDatasetType: "omop",
  });

  assertEquals(captured.statusCode, 400);
  assertEquals(captured.body, "Creating cache datasets is no longer supported");
  assertEquals(createCalls, 0);
});

Deno.test("create rejects a source-managed OMOP dataset", async () => {
  const { captured, createCalls } = await postCreate({
    type: "source",
    dataModel: "omop5-4",
    webApiManaged: false,
  });

  assertEquals(captured.statusCode, 400);
  assertEquals(
    captured.body,
    "Dataset type 'source' is not supported; create a WebAPI-managed dataset instead",
  );
  assertEquals(createCalls, 0);
});

Deno.test("create rejects a non-OMOP source dataset when webApiManaged is omitted", async () => {
  const { captured, createCalls } = await postCreate({
    type: "source",
    dataModel: "waveform",
  });

  assertEquals(captured.statusCode, 400);
  assertEquals(createCalls, 0);
});

Deno.test("snapshot rejects creating a new version of a source dataset", async () => {
  const getDatasetStub = stub(PortalAPI.prototype, "getDataset", () =>
    Promise.resolve({ type: "source", schemaName: "cdm", dialect: "postgres" } as never));
  const copyStub = stub(PortalAPI.prototype, "copyDataset", () => Promise.resolve({ id: "copy" }));
  try {
    const req = createMockRequest({
      body: { sourceStudyId: "source-1", newStudyName: "v2", type: "omop" },
      headers: AUTH,
    });
    const { res, captured } = createMockResponse();

    await handlerFor("post", SNAPSHOT_PATH)(req, res);

    assertEquals(captured.statusCode, 400);
    assertEquals(captured.body, "Creating new versions of source datasets is no longer supported");
    assertEquals(copyStub.calls.length, 0);
  } finally {
    getDatasetStub.restore();
    copyStub.restore();
  }
});

Deno.test("create rejects a non-WebAPI dataset whose type is not HANA or FHIR", async () => {
  const { captured, createCalls } = await postCreate({
    type: "non_omop",
    dialect: "postgres",
    dataModel: "waveform",
    webApiManaged: false,
  });

  assertEquals(captured.statusCode, 400);
  assertEquals(
    captured.body,
    "Dataset type 'non_omop' is not supported; create a WebAPI-managed dataset instead",
  );
  assertEquals(createCalls, 0);
});

Deno.test("create rejects an i2b2 dataset", async () => {
  const { captured, createCalls } = await postCreate({
    type: "i2b2",
    dialect: "postgres",
    dataModel: "v1.8.1",
    plugin: "i2b2_plugin",
    webApiManaged: false,
  });

  assertEquals(captured.statusCode, 400);
  assertEquals(
    captured.body,
    "Dataset type 'i2b2' is not supported; create a WebAPI-managed dataset instead",
  );
  assertEquals(createCalls, 0);
});

// --- Create data mart from a WebAPI dataset --------------------------------

const WEBAPI_PARENT = {
  id: "parent-1",
  type: "webapi",
  dialect: "postgres",
  schemaName: "demo_cdm",
  vocabSchemaName: "demo_vocab",
  resultsSchemaName: "demo_cdm_results",
};

interface SnapshotRun {
  captured: ReturnType<typeof createMockResponse>["captured"];
  copied: Record<string, unknown>[];
  flowStarts: unknown[][];
  registered: string[];
  dataModelLookups: number;
  errors: string[];
  cohortLookups: unknown[][];
}

async function postSnapshot(
  body: Record<string, unknown>,
  options: {
    parent?: Record<string, unknown>;
    flowStart?: () => Promise<unknown>;
    registration?: { synced: boolean; reason?: string };
    cohort?: () => Promise<(number | string)[] | null>;
  } = {},
): Promise<SnapshotRun> {
  const copied: Record<string, unknown>[] = [];
  const flowStarts: unknown[][] = [];
  const registered: string[] = [];
  const errors: string[] = [];
  const cohortLookups: unknown[][] = [];
  let dataModelLookups = 0;
  const stubs = [
    stub(AnalyticsSvcAPI.prototype, "getCohortPatientIds", (...args: unknown[]) => {
      cohortLookups.push(args);
      return (options.cohort ?? (() => Promise.resolve([7, 8, 9])))();
    }),
    stub(PortalAPI.prototype, "getDataset", () =>
      Promise.resolve((options.parent ?? WEBAPI_PARENT) as never)),
    stub(PortalAPI.prototype, "copyDataset", (input) => {
      copied.push(input as unknown as Record<string, unknown>);
      return Promise.resolve({ id: input.id });
    }),
    stub(PortalAPI.prototype, "syncWebApiSource", (id: string) => {
      registered.push(id);
      return Promise.resolve(options.registration ?? { synced: true });
    }),
    stub(JobPluginsAPI.prototype, "getDatamodels", () => {
      dataModelLookups++;
      return Promise.resolve([]);
    }),
    stub(JobPluginsAPI.prototype, "createDatamartCacheFlowRun", (...args: unknown[]) => {
      flowStarts.push(args);
      return (options.flowStart ?? (() => Promise.resolve({ flowRunId: "run-1" })))();
    }),
    stub(console, "error", (...args: unknown[]) => {
      errors.push(args.join(" "));
    }),
  ];
  try {
    const req = createMockRequest({
      body: { sourceStudyId: WEBAPI_PARENT.id, newStudyName: "mart", type: "webapi_datamart", ...body },
      headers: AUTH,
    });
    const { res, captured } = createMockResponse();
    await handlerFor("post", SNAPSHOT_PATH)(req, res);
    return { captured, copied, flowStarts, registered, dataModelLookups, errors, cohortLookups };
  } finally {
    stubs.forEach((s) => s.restore());
  }
}

const TIMESTAMP_MESSAGE = "snapshotCopyConfig.timestamp must be a date such as 2010-01-01 23:59:59";
const PERSON_TABLE = [{ tableName: "person", columnsToBeCopied: ["person_id"] }];

for (const [name, config, message] of [
  ["a snake_case table_config", { table_config: PERSON_TABLE }, "snapshotCopyConfig.table_config is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  ["a snake_case patients_to_be_copied", { patients_to_be_copied: [1, 2] }, "snapshotCopyConfig.patients_to_be_copied is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  ["an unknown key", { limit: 5 }, "snapshotCopyConfig.limit is not supported. Use tableConfig, patientsToBeCopied or timestamp"],
  ["a tableConfig that is not a list", { tableConfig: { tableName: "person" } }, "snapshotCopyConfig.tableConfig must be a list of { tableName, columnsToBeCopied }"],
  ["a tableConfig entry without columns", { tableConfig: [{ tableName: "person" }] }, "snapshotCopyConfig.tableConfig must be a list of { tableName, columnsToBeCopied }"],
  ["patientsToBeCopied that are not ids", { patientsToBeCopied: ["a"] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of null", { patientsToBeCopied: [null] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of true", { patientsToBeCopied: [true] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of false", { patientsToBeCopied: [false] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of the string 1e3", { patientsToBeCopied: ["1e3"] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of the string 0x10", { patientsToBeCopied: ["0x10"] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of the string  ", { patientsToBeCopied: [" "] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of the string empty", { patientsToBeCopied: [""] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of an empty list", { patientsToBeCopied: [[]] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id of 1.5", { patientsToBeCopied: [1.5] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["an empty tableConfig", { tableConfig: [] }, "snapshotCopyConfig.tableConfig must not be empty. Omit it to copy every table"],
  ["an empty patientsToBeCopied", { patientsToBeCopied: [] }, "snapshotCopyConfig.patientsToBeCopied must not be empty. Omit it to copy every patient"],
  ["a patient id of 1e21", { patientsToBeCopied: [1e21] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a patient id above 2^53", { patientsToBeCopied: [2 ** 53] }, "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids"],
  ["a table with no columns", { tableConfig: [{ tableName: "person", columnsToBeCopied: [] }] }, "snapshotCopyConfig.tableConfig columnsToBeCopied must not be empty. Omit the table to skip it, or list its columns"],
  ["a timestamp that is not a string", { timestamp: 20200101 }, "snapshotCopyConfig.timestamp must be a string"],
  ["a timestamp that is not a date", { timestamp: "not-a-date" }, TIMESTAMP_MESSAGE],
  ["a timestamp with an impossible day", { timestamp: "2010-02-30 00:00:00" }, TIMESTAMP_MESSAGE],
  ["a timestamp with an impossible time", { timestamp: "2010-01-01 25:00:00" }, TIMESTAMP_MESSAGE],
  ["a date filter and a table filter without the date column", { tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["condition_occurrence_id", "person_id"] }], timestamp: "1990-01-03" }, "snapshotCopyConfig.tableConfig: condition_occurrence must include condition_start_datetime when a date filter is set"],
  ["a date filter and a period table without its end column", { tableConfig: [{ tableName: "observation_period", columnsToBeCopied: ["person_id", "observation_period_start_date"] }], timestamp: "1990-01-03" }, "snapshotCopyConfig.tableConfig: observation_period must include observation_period_end_date when a date filter is set"],
  ["a cohort and a table filter without person_id", { tableConfig: [{ tableName: "measurement", columnsToBeCopied: ["measurement_id"] }], patientsToBeCopied: [1] }, "snapshotCopyConfig.tableConfig: measurement must include person_id when a cohort is set"],
  ["a cohort, a date filter and a table filter without either column", { tableConfig: [{ tableName: "measurement", columnsToBeCopied: ["measurement_id"] }], patientsToBeCopied: [1], timestamp: "1990-01-03" }, "snapshotCopyConfig.tableConfig: measurement must include person_id, measurement_date when a cohort or a date filter is set"],
  ["a date filter and two tables without their date columns", { tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["person_id"] }, { tableName: "observation_period", columnsToBeCopied: ["person_id", "observation_period_start_date"] }], timestamp: "1990-01-03" }, "snapshotCopyConfig.tableConfig: condition_occurrence must include condition_start_datetime; observation_period must include observation_period_end_date when a date filter is set"],
] as const) {
  Deno.test(`snapshot of a WebAPI dataset refuses ${name} without writing a row`, async () => {
    const run = await postSnapshot({ snapshotCopyConfig: config });

    assertEquals(run.captured.statusCode, 400);
    assertEquals(run.captured.body, message);
    assertEquals(run.copied.length, 0);
    assertEquals(run.flowStarts.length, 0);
    assertEquals(run.registered.length, 0);
  });
}

for (const [name, config] of [
  ["no snapshot config", undefined],
  ["an empty snapshot config", {}],
  ["a table filter", { tableConfig: PERSON_TABLE }],
  ["a patient filter", { patientsToBeCopied: [1, 2] }],
  ["a patient filter with a negative id", { patientsToBeCopied: [-1, 5] }],
  ["a patient filter sent as numeric strings", { patientsToBeCopied: ["1", "2"] }],
  ["a date filter", { timestamp: "2019-12-31 23:59:59" }],
  ["a date filter without a time", { timestamp: "2019-12-31" }],
  ["a patient and a date filter", { patientsToBeCopied: [1, 2], timestamp: "2019-12-31 23:59:59" }],
  ["a table, a patient and a date filter together", { tableConfig: PERSON_TABLE, patientsToBeCopied: [1, 2], timestamp: "2019-12-31 23:59:59" }],
  ["a table filter that lists the date column in another letter case", { tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["Condition_Occurrence_Id", "CONDITION_START_DATETIME"] }], timestamp: "1990-01-03" }],
  ["a table filter that lists a period table with both date columns and the person id", { tableConfig: [{ tableName: "observation_period", columnsToBeCopied: ["person_id", "observation_period_start_date", "observation_period_end_date"] }], patientsToBeCopied: [1], timestamp: "1990-01-03" }],
  ["a table filter of all columns and a date filter", { tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["*"] }], timestamp: "1990-01-03" }],
  ["a table filter of all columns and a cohort", { tableConfig: [{ tableName: "observation_period", columnsToBeCopied: ["*"] }], patientsToBeCopied: [1] }],
  ["a table filter without the date column when no date filter is set", { tableConfig: [{ tableName: "condition_occurrence", columnsToBeCopied: ["condition_occurrence_id"] }] }],
  ["a table filter of a table with no filter column and a date filter", { tableConfig: [{ tableName: "care_site", columnsToBeCopied: ["care_site_id"] }], patientsToBeCopied: [1], timestamp: "1990-01-03" }],
] as const) {
  Deno.test(`snapshot of a WebAPI dataset accepts ${name}`, async () => {
    const run = await postSnapshot({ snapshotCopyConfig: config });

    assertEquals(run.captured.statusCode, 200);
    assertEquals((run.captured.body as { flowRunId: string }).flowRunId, "run-1");
    assertEquals(run.copied.length, 1);
    assertEquals(run.flowStarts[0][2], config);
    assertEquals(run.copied[0].flowParameters, config ? { snapshotCopyConfig: config } : undefined);
  });
}

for (const type of ["source", "omop"]) {
  Deno.test(`snapshot of a WebAPI dataset refuses the type ${type} without writing a row`, async () => {
    const run = await postSnapshot({ type });

    assertEquals(run.captured.statusCode, 400);
    assertEquals(run.captured.body, "A data mart of a WebAPI dataset must have the type webapi_datamart");
    assertEquals(run.copied.length, 0);
  });
}

Deno.test("snapshot of a WebAPI dataset stores the data mart's own vocab schema and the parent's results schema, whatever the request sends", async () => {
  const run = await postSnapshot({
    vocabSchemaValue: "demo_vocab",
    resultsSchemaValue: "someone_elses_results",
  });

  assertEquals(run.captured.statusCode, 200);
  const row = run.copied[0];
  assertEquals(row.schemaName, `cdm${String(row.id).replace(/-/g, "")}`);
  assertEquals(row.vocabSchemaName, row.schemaName);
  assertEquals(row.resultsSchemaName, "demo_cdm_results");
});

for (const [name, type] of [["webapi_datamart", "webapi_datamart"], ["no type", undefined]] as const) {
  Deno.test(`snapshot of a WebAPI dataset stores the row as a data mart when the request sends ${name}`, async () => {
    const run = await postSnapshot({ type });

    assertEquals(run.captured.statusCode, 200);
    assertEquals(run.copied[0].type, "webapi_datamart");
  });
}

Deno.test("snapshot starts the data-mart build without looking up a data model flow", async () => {
  const run = await postSnapshot({ dataModel: "omop5-4" });

  assertEquals(run.dataModelLookups, 0);
  assertEquals(run.flowStarts.length, 1);
  const [datasetId, cacheDatasetId, , flowId] = run.flowStarts[0];
  assertEquals(datasetId, WEBAPI_PARENT.id);
  assertEquals(cacheDatasetId, run.copied[0].id);
  assertEquals(flowId, undefined);
});

Deno.test("snapshot registers the data mart as a WebAPI source after its build starts", async () => {
  const run = await postSnapshot({});

  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.registered, [run.copied[0].id]);
});

Deno.test("snapshot whose build fails to start leaves only the row and registers nothing", async () => {
  const run = await postSnapshot({}, { flowStart: () => Promise.reject(new Error("prefect down")) });

  assertEquals(run.captured.statusCode, 500);
  assertEquals(run.copied.length, 1);
  assertEquals(run.registered.length, 0);
});

Deno.test("snapshot still answers 200 when the WebAPI registration fails, and logs how to retry", async () => {
  const run = await postSnapshot({}, { registration: { synced: false, reason: "HTTP 502" } });

  assertEquals(run.captured.statusCode, 200);
  assertEquals((run.captured.body as { flowRunId: string }).flowRunId, "run-1");
  const id = run.copied[0].id;
  assertEquals(
    run.errors.some((e) => e.includes("HTTP 502") && e.includes(`/system-portal/dataset/${id}/sync-webapi-source`)),
    true,
  );
});

for (const [name, parent, message] of [
  ["an omop dataset", { ...WEBAPI_PARENT, type: "omop" }, "Data marts can only be created from WebAPI datasets"],
  ["a HANA WebAPI dataset", { ...WEBAPI_PARENT, dialect: "hana" }, "Data marts cannot be created from HANA datasets"],
  ["a WebAPI dataset with no CDM schema", { ...WEBAPI_PARENT, schemaName: " " }, "The dataset has no CDM schema to copy"],
  ["a WebAPI dataset with no results schema", { ...WEBAPI_PARENT, resultsSchemaName: "" }, "The dataset needs a results schema that differs from its CDM schema"],
  ["a WebAPI dataset whose results schema is its CDM schema", { ...WEBAPI_PARENT, resultsSchemaName: "DEMO_CDM" }, "The dataset needs a results schema that differs from its CDM schema"],
] as const) {
  Deno.test(`snapshot refuses ${name} without writing a row`, async () => {
    const run = await postSnapshot({}, { parent: parent as Record<string, unknown> });

    assertEquals(run.captured.statusCode, 400);
    assertEquals(run.captured.body, message);
    assertEquals(run.copied.length, 0);
    assertEquals(run.flowStarts.length, 0);
  });
}

Deno.test("snapshot treats a null snapshot config as none", async () => {
  const run = await postSnapshot({ snapshotCopyConfig: null });

  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.flowStarts[0][2], undefined);
  assertEquals(run.copied[0].flowParameters, undefined);
});

Deno.test("getDatamartCreationError refuses a snapshot config that is not an object", () => {
  assertEquals(getDatamartCreationError(WEBAPI_PARENT, "timestamp")?.includes("must be an object"), true);
  assertEquals(getDatamartCreationError(WEBAPI_PARENT, [{ timestamp: "x" }])?.includes("must be an object"), true);
  assertEquals(getDatamartCreationError(WEBAPI_PARENT, null), null);
});

// --- PortalAPI.syncWebApiSource --------------------------------------------

async function syncWith(post: () => Promise<unknown>) {
  const api = new PortalAPI("Bearer t");
  const calls: string[] = [];
  (api as unknown as { channel: unknown }).channel = {
    post: (url: string) => {
      calls.push(url);
      return post();
    },
  };
  return { result: await api.syncWebApiSource("dm-1"), calls };
}

Deno.test("syncWebApiSource posts to the portal's sync-webapi-source route", async () => {
  const { result, calls } = await syncWith(() => Promise.resolve({ status: 200, data: { id: "dm-1", synced: true } }));
  assertEquals(result, { synced: true });
  assertEquals(calls, ["http://portal-server.test/dataset/dm-1/sync-webapi-source"]);
});

Deno.test("syncWebApiSource reports a non-2xx answer as not synced", async () => {
  const { result } = await syncWith(() => Promise.resolve({ status: 502, data: { message: "boom" } }));
  assertEquals(result, { synced: false, reason: "HTTP 502" });
});

Deno.test("syncWebApiSource reports synced: false as not synced", async () => {
  const { result } = await syncWith(() => Promise.resolve({ status: 200, data: { id: "dm-1", synced: false } }));
  assertEquals(result.synced, false);
});

Deno.test("syncWebApiSource reports a failed call as not synced instead of throwing", async () => {
  const { result } = await syncWith(() => Promise.reject(new Error("channel closed")));
  assertEquals(result.synced, false);
  assertEquals(result.reason?.includes("channel closed"), true);
});

Deno.test("schema preparation skips a No CDM request that still carries a dialect", async () => {
  const { generateDatasetSchema } = await import("../GenerateDatasetSchema.ts");
  const req = createMockRequest({
    body: { schemaOption: "no_cdm", dialect: "postgres", tokenStudyCode: "TOKEN_1" },
    headers: AUTH,
  });
  const { res, captured } = createMockResponse();
  let nextCalls = 0;

  // deno-lint-ignore no-explicit-any
  await generateDatasetSchema(req as any, res as any, () => {
    nextCalls++;
  });

  assertEquals(nextCalls, 1);
  assertEquals(captured.statusCode, null);
  assertEquals((req as { body: { schemaName?: string } }).body.schemaName, undefined);
});

Deno.test("snapshot answers 400 and copies nothing for a dataset without a CDM", async () => {
  const getDatasetStub = stub(PortalAPI.prototype, "getDataset", () =>
    Promise.resolve({ schemaOption: "no_cdm", schemaName: null } as never));
  const copyStub = stub(PortalAPI.prototype, "copyDataset", () => Promise.resolve({ id: "copy" }));
  try {
    const req = createMockRequest({ body: { sourceStudyId: "no-cdm" }, headers: AUTH });
    const { res, captured } = createMockResponse();

    await handlerFor("post", SNAPSHOT_PATH)(req, res);

    assertEquals(captured.statusCode, 400);
    assertEquals(captured.body, "This dataset has no CDM.");
    assertEquals(copyStub.calls.length, 0);
  } finally {
    getDatasetStub.restore();
    copyStub.restore();
  }
});

const PICKED_PA_CONFIG_ID = "33333333-3333-3333-3333-333333333333";

Deno.test("snapshot sends the picked data exploration configuration to the portal", async () => {
  const run = await postSnapshot({ paConfigId: PICKED_PA_CONFIG_ID });

  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.copied[0].paConfigId, PICKED_PA_CONFIG_ID);
});

for (const [name, body] of [
  ["no paConfigId", {}],
  ["a null paConfigId", { paConfigId: null }],
] as const) {
  Deno.test(`snapshot with ${name} leaves the configuration to the portal`, async () => {
    const run = await postSnapshot(body);

    assertEquals(run.captured.statusCode, 200);
    assertEquals(run.copied[0].paConfigId, undefined);
  });
}

for (const paConfigId of ["", "pa-1", 5, ["33333333-3333-3333-3333-333333333333"]]) {
  Deno.test(`snapshot refuses the paConfigId ${JSON.stringify(paConfigId)} without writing a row`, async () => {
    const run = await postSnapshot({ paConfigId });

    assertEquals(run.captured.statusCode, 400);
    assertEquals(run.captured.body, "paConfigId must be a UUID");
    assertEquals(run.copied.length, 0);
    assertEquals(run.flowStarts.length, 0);
  });
}

// --- Cohort filter resolved on the server ----------------------------------

Deno.test("snapshot resolves the cohort's patients and hands the flow only the resolved list", async () => {
  const run = await postSnapshot({
    snapshotCopyConfig: { cohortDefinitionId: 12, timestamp: "2019-12-31 23:59:59" },
  });

  const expected = { timestamp: "2019-12-31 23:59:59", patientsToBeCopied: [7, 8, 9] };
  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.cohortLookups, [[WEBAPI_PARENT.id, 12]]);
  assertEquals(run.flowStarts[0][2], expected);
  assertEquals(run.copied[0].flowParameters, { snapshotCopyConfig: expected });
});

Deno.test("snapshot accepts a cohort id sent as a numeric string", async () => {
  const run = await postSnapshot({ snapshotCopyConfig: { cohortDefinitionId: "12" } });

  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.flowStarts[0][2], { patientsToBeCopied: [7, 8, 9] });
});

for (const [name, config, message] of [
  ["a cohort id that is not an integer", { cohortDefinitionId: "abc" }, "snapshotCopyConfig.cohortDefinitionId must be an integer cohort id"],
  ["a negative cohort id", { cohortDefinitionId: -1 }, "snapshotCopyConfig.cohortDefinitionId must be an integer cohort id"],
  ["a cohort id of null", { cohortDefinitionId: null }, "snapshotCopyConfig.cohortDefinitionId must be an integer cohort id"],
  ["a cohort id above the 32-bit range", { cohortDefinitionId: 2147483648 }, "snapshotCopyConfig.cohortDefinitionId must be an integer cohort id"],
  [
    "a cohort id together with a patient list",
    { cohortDefinitionId: 12, patientsToBeCopied: [1] },
    "snapshotCopyConfig.cohortDefinitionId and patientsToBeCopied cannot both be set. Send one of them",
  ],
  [
    "a cohort id and a table filter without person_id",
    { cohortDefinitionId: 12, tableConfig: [{ tableName: "measurement", columnsToBeCopied: ["measurement_id"] }] },
    "snapshotCopyConfig.tableConfig: measurement must include person_id when a cohort is set",
  ],
  [
    "a cohort id, a date filter and a table filter without either column",
    { cohortDefinitionId: 12, timestamp: "1990-01-03", tableConfig: [{ tableName: "measurement", columnsToBeCopied: ["measurement_id"] }] },
    "snapshotCopyConfig.tableConfig: measurement must include person_id, measurement_date when a cohort or a date filter is set",
  ],
] as const) {
  Deno.test(`snapshot refuses ${name} without a lookup or a row`, async () => {
    const run = await postSnapshot({ snapshotCopyConfig: config });

    assertEquals(run.captured.statusCode, 400);
    assertEquals(run.captured.body, message);
    assertEquals(run.cohortLookups.length, 0);
    assertEquals(run.copied.length, 0);
  });
}

Deno.test("snapshot refuses a cohort that is not in the dataset without writing a row", async () => {
  const run = await postSnapshot(
    { snapshotCopyConfig: { cohortDefinitionId: 99 } },
    { cohort: () => Promise.resolve(null) },
  );

  assertEquals(run.captured.statusCode, 400);
  assertEquals(run.captured.body, "Cohort 99 was not found in the dataset");
  assertEquals(run.copied.length, 0);
  assertEquals(run.flowStarts.length, 0);
});

Deno.test("snapshot refuses a cohort with no patients without writing a row", async () => {
  const run = await postSnapshot(
    { snapshotCopyConfig: { cohortDefinitionId: 12 } },
    { cohort: () => Promise.resolve([]) },
  );

  assertEquals(run.captured.statusCode, 400);
  assertEquals(run.captured.body, "Cohort 12 has no patients to copy");
  assertEquals(run.copied.length, 0);
  assertEquals(run.flowStarts.length, 0);
});

Deno.test("snapshot answers 502 and writes nothing when the cohort lookup fails", async () => {
  const run = await postSnapshot(
    { snapshotCopyConfig: { cohortDefinitionId: 12 } },
    { cohort: () => Promise.reject(new Error("analytics down")) },
  );

  assertEquals(run.captured.statusCode, 502);
  assertEquals(run.copied.length, 0);
  assertEquals(run.flowStarts.length, 0);
  assertEquals(run.registered.length, 0);
});

Deno.test("snapshot keeps the table filter and date and drops the cohort id", async () => {
  const run = await postSnapshot({
    snapshotCopyConfig: { cohortDefinitionId: 12, tableConfig: PERSON_TABLE, timestamp: "2019-12-31 23:59:59" },
  });

  const expected = { tableConfig: PERSON_TABLE, timestamp: "2019-12-31 23:59:59", patientsToBeCopied: [7, 8, 9] };
  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.flowStarts[0][2], expected);
  assertEquals(run.copied[0].flowParameters, { snapshotCopyConfig: expected });
});

Deno.test("snapshot stores each resolved patient once", async () => {
  const run = await postSnapshot(
    { snapshotCopyConfig: { cohortDefinitionId: 12 } },
    { cohort: () => Promise.resolve([7, 8, 7, 9, 8]) },
  );

  assertEquals(run.captured.statusCode, 200);
  assertEquals(run.flowStarts[0][2], { patientsToBeCopied: [7, 8, 9] });
});

Deno.test("snapshot answers 5xx and writes nothing when the resolved ids are invalid", async () => {
  const run = await postSnapshot(
    { snapshotCopyConfig: { cohortDefinitionId: 12 } },
    { cohort: () => Promise.resolve([7, "x"]) },
  );

  assertEquals(run.captured.statusCode, 502);
  assertEquals(run.copied.length, 0);
  assertEquals(run.flowStarts.length, 0);
});

// --- AnalyticsSvcAPI.getCohortPatientIds -----------------------------------

function cohortLookupWith(get: (url: string) => Promise<unknown>) {
  const api = new AnalyticsSvcAPI("Bearer t");
  const urls: string[] = [];
  (api as unknown as { channel: unknown }).channel = {
    get: (url: string) => {
      urls.push(url);
      return get(url);
    },
  };
  return { api, urls };
}

Deno.test("getCohortPatientIds asks for the cohort by id with the dataset id encoded", async () => {
  const { api, urls } = cohortLookupWith(() =>
    Promise.resolve({ status: 200, data: { data: [{ id: 12, patientIds: [7, 8] }] } })
  );
  const ids = await api.getCohortPatientIds("ds/1 a", 12);

  assertEquals(ids, [7, 8]);
  assertEquals(urls.length, 1);
  assertEquals(urls[0].endsWith("cohort/ID/12?datasetId=ds%2F1%20a"), true);
});

Deno.test("getCohortPatientIds returns null when the dataset has no such cohort", async () => {
  const { api } = cohortLookupWith(() => Promise.resolve({ status: 200, data: { data: [] } }));
  assertEquals(await api.getCohortPatientIds("ds", 12), null);
});

Deno.test("getCohortPatientIds returns an empty list for a cohort with no patients", async () => {
  const { api } = cohortLookupWith(() =>
    Promise.resolve({ status: 200, data: { data: [{ id: 12, patientIds: [] }] } })
  );
  assertEquals(await api.getCohortPatientIds("ds", 12), []);
});

for (const [name, answer] of [
  ["a non-2xx status", { status: 500, data: { data: [{ patientIds: [1] }] } }],
  ["a failure object without data", { ok: false, status: 500, body: "boom" }],
  ["a body without a data list", { status: 200, data: {} }],
  ["a cohort row without patient ids", { status: 200, data: { data: [{ id: 12 }] } }],
  ["a patient id list holding an undefined entry", { status: 200, data: { data: [{ patientIds: [1, undefined] }] } }],
] as const) {
  Deno.test(`getCohortPatientIds throws on ${name}`, async () => {
    const { api } = cohortLookupWith(() => Promise.resolve(answer));
    await assertRejects(() => api.getCohortPatientIds("ds", 12));
  });
}

Deno.test("getSnapshotConfigError bounds the cohort id to a 32-bit integer", () => {
  const allow = { allowCohortDefinitionId: true };
  const bad = "snapshotCopyConfig.cohortDefinitionId must be an integer cohort id";
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: 2147483647 }, allow), null);
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: "2147483647" }, allow), null);
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: 2147483648 }, allow), bad);
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: "2147483648" }, allow), bad);
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: "99999999999999999999999" }, allow), bad);
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: null }, allow), bad);
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: null }), 
    "snapshotCopyConfig.cohortDefinitionId is not supported. Use tableConfig, patientsToBeCopied or timestamp");
});

Deno.test("getSnapshotConfigError requires the patient column when a cohort id is set", () => {
  const allow = { allowCohortDefinitionId: true };
  const measurement = (columnsToBeCopied: string[]) => [{ tableName: "measurement", columnsToBeCopied }];
  assertEquals(
    getSnapshotConfigError({ cohortDefinitionId: 12, tableConfig: measurement(["measurement_id"]) }, allow),
    "snapshotCopyConfig.tableConfig: measurement must include person_id when a cohort is set",
  );
  assertEquals(
    getSnapshotConfigError({ cohortDefinitionId: 12, tableConfig: measurement(["measurement_id", "person_id"]) }, allow),
    null,
  );
  assertEquals(getSnapshotConfigError({ cohortDefinitionId: 12 }, allow), null);
  assertEquals(
    getSnapshotConfigError(
      { cohortDefinitionId: 12, timestamp: "1990-01-03", tableConfig: measurement(["measurement_id", "person_id"]) },
      allow,
    ),
    "snapshotCopyConfig.tableConfig: measurement must include measurement_date when a cohort or a date filter is set",
  );
});
