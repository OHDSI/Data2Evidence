import { assertEquals, assertRejects } from "@std/assert";

// Stub the Trex global and SERVICE_ROUTES env BEFORE importing any module
// that constructs an API class or reads env at load time. Static imports
// are hoisted, so we use dynamic imports for the modules-under-test.
// deno-lint-ignore no-explicit-any
(globalThis as any).Trex = (globalThis as any).Trex ?? {
  tokioChannel: () => ({
    get: () => Promise.resolve({ data: undefined }),
    post: () => Promise.resolve({ data: undefined }),
    put: () => Promise.resolve({ data: undefined }),
    delete: () => Promise.resolve({ data: undefined }),
  }),
};

// `env.ts` parses SERVICE_ROUTES once per process, and the test files share a
// process, so merge rather than overwrite.
const existingServiceRoutes = (() => {
  const raw = Deno.env.get("SERVICE_ROUTES");
  if (!raw) {
    return {};
  }
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
})();
Deno.env.set(
  "SERVICE_ROUTES",
  JSON.stringify({
    terminology: "http://localhost:0",
    portalServer: "http://localhost:0",
    bookmark: "http://localhost:0",
    analytics: "http://localhost:0",
    ...existingServiceRoutes,
  }),
);

const { default: fastify } = await import("fastify");
const { serializerCompiler, validatorCompiler } = await import(
  "fastify-type-provider-zod"
);
const { conceptset } = await import("./conceptset.ts");
const { cohortdefinition } = await import("./cohortdefinition.ts");
const { WebApiConceptSetAPI } = await import("../api/WebApiConceptSetAPI.ts");
const { WebAPIAPI } = await import("../api/WebAPIAPI.ts");
const { ConceptSetNotFoundError } = await import(
  "../errors/ConceptSetErrors.ts"
);
const { CohortDefinitionNotFoundError } = await import(
  "../errors/CohortDefinitionErrors.ts"
);

const buildApp = async () => {
  const app = fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook("preHandler", (req, _res, done) => {
    req.token = "Bearer token";
    req.datasetId = "dataset-1";
    done();
  });
  app.register(conceptset, { prefix: "/conceptset" });
  app.register(cohortdefinition, { prefix: "/cohortdefinition" });
  await app.ready();
  return app;
};

// Answers every WebAPI request with the given status and records the URLs.
const stubFetch = (status: number, body: unknown = null) => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    urls.push(String(input instanceof Request ? input.url : input));
    return Promise.resolve(
      new Response(body === null ? null : JSON.stringify(body), { status }),
    );
  }) as typeof fetch;
  return {
    urls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
};

Deno.test("GET /conceptset/webapi:N returns 404 when WebAPI has no such concept set", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/conceptset/webapi:42",
    });

    assertEquals(response.statusCode, 404);
    assertEquals(response.json(), {
      statusCode: 404,
      error: "Not Found",
      message: "Concept set webapi:42 was not found",
    });
    assertEquals(stub.urls.length, 1);
    assertEquals(stub.urls[0].endsWith("/conceptset/42"), true);
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("GET /conceptset/webapi:N still returns 500 for other WebAPI failures", async () => {
  const stub = stubFetch(500);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/conceptset/webapi:42",
    });

    assertEquals(response.statusCode, 500);
    assertEquals(
      response.json().message,
      "Failed to fetch WebAPI concept set 42: 500",
    );
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("GET /conceptset/webapi:N still returns the concept set when it exists", async () => {
  const stub = stubFetch(200, { id: 42, name: "Existing set" });
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/conceptset/webapi:42",
    });

    assertEquals(response.statusCode, 200);
    assertEquals(response.json().id, "webapi:42");
    assertEquals(response.json().name, "Existing set");
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("GET /conceptset/webapi:N/expression returns 404 when WebAPI has no such concept set", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/conceptset/webapi:42/expression",
    });

    assertEquals(response.statusCode, 404);
    assertEquals(
      response.json().message,
      "Concept set webapi:42 was not found",
    );
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("POST /conceptset/included-concepts returns 404 for a missing WebAPI concept set", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/conceptset/included-concepts",
      payload: { conceptSetIds: ["webapi:42"], datasetId: "dataset-1" },
    });

    assertEquals(response.statusCode, 404);
    assertEquals(
      response.json().message,
      "Concept set webapi:42 was not found",
    );
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("PUT /conceptset/webapi:N returns 404 when WebAPI has no such concept set", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "PUT",
      url: "/conceptset/webapi:42",
      payload: { name: "Renamed" },
    });

    assertEquals(response.statusCode, 404);
    assertEquals(
      response.json().message,
      "Concept set webapi:42 was not found",
    );
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("PUT /conceptset/webapi:N/items returns 404 when WebAPI has no such concept set", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "PUT",
      url: "/conceptset/webapi:42/items",
      payload: [],
    });

    assertEquals(response.statusCode, 404);
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("PUT /conceptset/webapi:N keeps returning 409 for a duplicate name", async () => {
  const stub = stubFetch(409);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "PUT",
      url: "/conceptset/webapi:42",
      payload: { name: "Taken" },
    });

    assertEquals(response.statusCode, 409);
    assertEquals(response.json().error, "CONCEPT_SET_NAME_EXISTS");
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("GET /cohortdefinition/:id returns 404 when WebAPI has no such cohort definition", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/cohortdefinition/42",
    });

    assertEquals(response.statusCode, 404);
    assertEquals(response.json(), {
      statusCode: 404,
      error: "Not Found",
      message: "Cohort definition 42 was not found",
    });
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("GET /cohortdefinition/:id/copy returns 404 when WebAPI has no such cohort definition", async () => {
  const stub = stubFetch(404);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/cohortdefinition/42/copy",
    });

    assertEquals(response.statusCode, 404);
    assertEquals(
      response.json().message,
      "Cohort definition 42 was not found",
    );
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("GET /cohortdefinition/:id still returns 500 for other WebAPI failures", async () => {
  const stub = stubFetch(503);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/cohortdefinition/42",
    });

    assertEquals(response.statusCode, 500);
  } finally {
    await app.close();
    stub.restore();
  }
});

Deno.test("WebAPI clients report a 404 on delete as a missing resource", async () => {
  const stub = stubFetch(404);
  try {
    await assertRejects(
      () => new WebApiConceptSetAPI("token").deleteConceptSet(42),
      ConceptSetNotFoundError,
      "Concept set webapi:42 was not found",
    );
    await assertRejects(
      () => new WebAPIAPI("token").deleteCohortDefinition(42),
      CohortDefinitionNotFoundError,
      "Cohort definition 42 was not found",
    );
  } finally {
    stub.restore();
  }
});
