import { assertEquals } from "@std/assert";

// Set before the dynamic imports below, which read both at load time.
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
const { serializerCompiler, validatorCompiler } = await import(
  "fastify-type-provider-zod"
);
const { source } = await import("../routes/source.ts");
const { PortalServerAPI } = await import("../api/PortalServerAPI.ts");

const omop = {
  id: "omop-1",
  dialect: "postgres",
  schemaName: "cdm",
  vocabSchemaName: "vocab",
  studyDetail: { name: "OMOP" },
};
const noCdm = {
  id: "no-cdm-1",
  dialect: null,
  schemaName: null,
  vocabSchemaName: null,
  studyDetail: { name: "No CDM" },
};

// Goes through the route, because its response schema is what rejects nulls.
const getJson = async (url: string, datasets: unknown[]) => {
  const original = PortalServerAPI.prototype.getResearcherDatasets;
  // deno-lint-ignore no-explicit-any
  PortalServerAPI.prototype.getResearcherDatasets = (() => Promise.resolve(datasets)) as any;
  const app = fastify();
  try {
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    app.decorateRequest("token", "Bearer t");
    await app.register(source);
    const response = await app.inject({ method: "GET", url });
    return { status: response.statusCode, body: response.json() };
  } finally {
    await app.close();
    PortalServerAPI.prototype.getResearcherDatasets = original;
  }
};

Deno.test("source list leaves out a dataset without a CDM and keeps the rest", async () => {
  const { status, body } = await getJson("/sources", [noCdm, omop]);

  assertEquals(status, 200);
  assertEquals(body.map((s: { sourceKey: string }) => s.sourceKey), ["omop-1"]);
});

Deno.test("source list is empty when no dataset has a CDM", async () => {
  const { status, body } = await getJson("/sources", [noCdm]);

  assertEquals(status, 200);
  assertEquals(body, []);
});

Deno.test("daimon priority leaves out a dataset without a CDM", async () => {
  const { status, body } = await getJson("/daimon/priority", [noCdm, omop]);

  assertEquals(status, 200);
  assertEquals(Object.keys(body), ["cdm"]);
});
