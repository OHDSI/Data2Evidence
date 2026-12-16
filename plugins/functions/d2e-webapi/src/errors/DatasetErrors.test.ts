import { assertEquals, assertRejects } from "@std/assert";

// deno-lint-ignore no-explicit-any
(globalThis as any).Trex = (globalThis as any).Trex ?? {
  tokioChannel: () => ({ get: () => Promise.resolve({ data: undefined }) }),
};
// The test files share a process, so keep the routes another file already set.
Deno.env.set(
  "SERVICE_ROUTES",
  JSON.stringify({
    terminology: "http://localhost:0",
    portalServer: "http://localhost:0",
    bookmark: "http://localhost:0",
    analytics: "http://localhost:0",
    ...JSON.parse(Deno.env.get("SERVICE_ROUTES") || "{}"),
  }),
);

const { default: fastify } = await import("fastify");
const { DatasetHasNoCdmError, errorHandler } = await import("./DatasetErrors.ts");
const { PortalServerAPI } = await import("../api/PortalServerAPI.ts");
const { AnalyticsSvcAPI } = await import("../api/AnalyticsAPI.ts");
const { TrexDAO } = await import("../dao/trex.dao.ts");
const { generateCohort } = await import("../services/cohortdefinition.service.ts");

const BODY = {
  status: 400,
  code: "DATASET_HAS_NO_CDM",
  message: "This dataset has no CDM.",
};

// Same error shape as Trex's internal channel gives for a non-2xx answer.
const upstreamNoCdm = () =>
  Object.assign(new Error("Request failed with status 400: Bad Request"), {
    status: 400,
    code: "ERR_HTTP_400",
    response: { status: 400, data: BODY },
  });

const respondTo = async (error: Error) => {
  const app = fastify();
  app.setErrorHandler(errorHandler);
  app.get("/", () => Promise.reject(error));
  const response = await app.inject("/");
  await app.close();
  return { status: response.statusCode, body: response.json() };
};

Deno.test("answers 400 with the code for our own No CDM error", async () => {
  assertEquals(await respondTo(new DatasetHasNoCdmError()), { status: 400, body: BODY });
});

Deno.test("passes on the No CDM answer of another service", async () => {
  assertEquals(await respondTo(upstreamNoCdm()), { status: 400, body: BODY });
});

Deno.test("leaves other errors to Fastify", async () => {
  const { status, body } = await respondTo(new Error("boom"));
  assertEquals(status, 500);
  assertEquals(body.message, "boom");
});

Deno.test("concept queries and cohort generation stop for a dataset without a CDM", async () => {
  const proto = PortalServerAPI.prototype;
  const { getDataset, getStudy } = proto;
  // deno-lint-ignore no-explicit-any
  proto.getDataset = proto.getStudy = (() => Promise.resolve({ id: "d", schemaName: null })) as any;
  try {
    await assertRejects(() => TrexDAO.getTrexDao("Bearer t", "d"), DatasetHasNoCdmError);
    await assertRejects(() => generateCohort("Bearer t", "d", 1), DatasetHasNoCdmError);
  } finally {
    proto.getDataset = getDataset;
    proto.getStudy = getStudy;
  }
});

Deno.test("the CDM version lookup keeps the No CDM answer", async () => {
  const api = new AnalyticsSvcAPI("Bearer t");
  // deno-lint-ignore no-explicit-any
  (api as any).analyticsapi = { get: () => Promise.reject(upstreamNoCdm()) };
  const error = await assertRejects(() => api.getCdmVersion("d"));
  assertEquals(await respondTo(error as Error), { status: 400, body: BODY });
});
