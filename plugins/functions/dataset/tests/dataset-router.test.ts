import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import {
  createMockRequest,
  createMockResponse,
} from "../../_shared/testing/http-doubles.ts";
import { findHandler } from "../../_shared/testing/router-helpers.ts";
import { DatasetRouter } from "../router.ts";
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
