import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createMockResponse } from "../../../_shared/testing/http-doubles.ts";
import { noCdmErrorHandler } from "./NoCdmErrorHandler.ts";
import pako from "pako";
import studyDbCredentialMiddleware from "./StudyDbCredential";
import { env } from "../env";

const zlibBase64 = (o: unknown) =>
    btoa(String.fromCharCode(...pako.deflate(JSON.stringify(o))));

const defaultCredential = {
    dialect: "postgresql",
    schema: "default_schema",
    code: "default",
};

const makeReq = (overrides: Record<string, unknown> = {}) =>
    ({
        url: "/analytics-svc/api/services/population/json/patientcount",
        originalUrl: "/analytics-svc/api/services/population/json/patientcount",
        headers: {},
        query: {},
        body: {},
        studiesDbMetadata: {
            studies: [
                {
                    id: "known-dataset",
                    tokenStudyCode: "known-token",
                    databaseName: "db",
                    databaseCode: "db",
                    schemaName: "cdm",
                },
                {
                    id: "other-dataset",
                    tokenStudyCode: "other-token",
                    databaseName: "other",
                    databaseCode: "other",
                    schemaName: "other_cdm",
                },
            ],
        },
        dbCredentials: {
            analyticsCredentials: {
                default: defaultCredential,
                db: { dialect: "postgresql", schema: "cdm", code: "db" },
                other: { dialect: "postgresql", schema: "other_cdm", code: "other" },
            },
        },
        ...overrides,
    }) as any;

// Stubs the portal call in addConfigMetadataToReq. Records each requested URL.
// The tests do not use the network.
const withPortalStub = async (fn: (urls: string[]) => Promise<void>) => {
    const urls: string[] = [];
    const g = globalThis as any;
    const previousTrex = g.Trex;
    const previousRoutes = (env as any).SERVICE_ROUTES;
    (env as any).SERVICE_ROUTES = { portalServer: "http://portal" };
    g.Trex = {
        tokioChannel: () => ({
            get: async (url: string) => {
                urls.push(url);
                return {
                    data: {
                        meta: {
                            configId: "c",
                            configVersion: "1",
                            dependentConfig: { configId: "d", configVersion: "1" },
                        },
                    },
                };
            },
        }),
    };
    try {
        await fn(urls);
    } finally {
        g.Trex = previousTrex;
        (env as any).SERVICE_ROUTES = previousRoutes;
    }
};

const run = async (req: any) => {
    let nextArg: unknown = "not-called";
    await studyDbCredentialMiddleware(req, {}, (arg?: unknown) => {
        nextArg = arg;
    });
    return nextArg;
};

Deno.test(
    "rejects a user request naming a dataset that is not a known study",
    async () => {
        const req = makeReq({ query: { datasetId: "someone-elses-dataset" } });
        const err = (await run(req)) as { status?: number; message?: string };

        assert(err instanceof Error);
        assertEquals(err.status, 403);
        assertStringIncludes(err.message, "Unknown or inaccessible dataset");
        assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
    }
);

Deno.test(
    "rejects an unknown dataset carried in the request body",
    async () => {
        const req = makeReq({ body: { datasetId: "someone-elses-dataset" } });
        const err = (await run(req)) as { status?: number };

        assertEquals(err?.status, 403);
        assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
    }
);

Deno.test(
    "requires a top-level datasetId when a zlib-encoded body mriquery names one",
    async () => {
        const req = makeReq({
            body: { mriquery: zlibBase64({ datasetId: "known-dataset" }) },
        });
        const err = (await run(req)) as { status?: number; message?: string };

        assertEquals(err?.status, 400);
        assertStringIncludes(err?.message ?? "", "datasetId is required");
        assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
    }
);

Deno.test(
    "requires a top-level datasetId when a query mriquery names one",
    async () => {
        const req = makeReq({
            query: { mriquery: zlibBase64({ datasetId: "known-dataset" }) },
        });
        const err = (await run(req)) as { status?: number };

        assertEquals(err?.status, 400);
        assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
    }
);

Deno.test(
    "uses the top-level datasetId when the mriquery names another known dataset",
    async () => {
        await withPortalStub(async (urls) => {
            const req = makeReq({
                query: {
                    datasetId: "known-dataset",
                    mriquery: zlibBase64({ datasetId: "other-dataset" }),
                },
            });
            const nextArg = await run(req);

            assertEquals(nextArg, undefined);
            assertEquals(req.selectedstudyDbMetadata.id, "known-dataset");
            assertEquals(req.dbCredentials.studyAnalyticsCredential.schema, "cdm");
            assertEquals(urls.length, 1);
            assertStringIncludes(urls[0], "datasetId=known-dataset");
            assertEquals(req.paConfigId, "c");
        });
    }
);

Deno.test(
    "rejects an unknown top-level datasetId with 403 when an mriquery names a known one",
    async () => {
        const req = makeReq({
            query: {
                datasetId: "someone-elses-dataset",
                mriquery: zlibBase64({ datasetId: "known-dataset" }),
            },
        });
        const err = (await run(req)) as { status?: number };

        assertEquals(err?.status, 403);
        assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
    }
);

Deno.test(
    "falls back to the default connection when no dataset is named",
    async () => {
        const req = makeReq({ url: "/alpdb/schema/exists" });
        const nextArg = await run(req);

        assertEquals(nextArg, undefined);
        assertEquals(
            req.dbCredentials.studyAnalyticsCredential,
            defaultCredential
        );
    }
);

Deno.test("rejects a dataset without a CDM with 400", async () => {
    const req = makeReq({ query: { datasetId: "no-cdm" } });
    req.studiesDbMetadata.studies.push({
        id: "no-cdm",
        schemaOption: "no_cdm",
        databaseName: null,
        schemaName: null,
    });
    const err = (await run(req)) as { statusCode?: number };

    assertEquals(err.statusCode, 400);
    const { res, captured } = createMockResponse();
    noCdmErrorHandler(err, req, res, () => {
        throw new Error("No CDM should be handled");
    });
    assertEquals(captured.statusCode, 400);
    assertEquals(captured.jsonCalled, true);
    assertEquals(captured.body, {
        code: "NO_CDM",
        message: "This dataset has no CDM.",
    });
});

Deno.test("forwards unrelated 400 errors unchanged", () => {
    const err = Object.assign(new Error("Bad request"), { statusCode: 400 });
    const { res, captured } = createMockResponse();
    let forwarded: unknown;
    noCdmErrorHandler(err, makeReq(), res, (error) => {
        forwarded = error;
    });
    assert(forwarded === err);
    assertEquals(captured.statusCode, null);
});

Deno.test("keeps a broken CDM dataset apart from one without a CDM", async () => {
    const req = makeReq({ query: { datasetId: "broken" } });
    req.studiesDbMetadata.studies.push({
        id: "broken",
        schemaOption: "existing_cdm",
        databaseName: "db",
        schemaName: null,
    });
    const err = (await run(req)) as { statusCode?: number; message: string };

    assertEquals(err.statusCode, undefined);
    assertStringIncludes(err.message, "schemaName is empty");
});

const NO_CDM_ID = "aa00de1c-6e41-47a7-b7be-bd161ec6d80d";
const NO_CDM_CACHE = "aa00de1c_6e41_47a7_b7be_bd161ec6d80d";
const SERVICES = "/analytics-svc/api/services";
const RESULTS = `${SERVICES}/data-characterization/${NO_CDM_CACHE}/_v.demo_cdm/dc_results`;

const noCdmReq = (path: string, method = "GET") => {
    const url = `${path}?datasetId=${NO_CDM_ID}`;
    const req = makeReq({
        url,
        originalUrl: url,
        method,
        query: { datasetId: NO_CDM_ID },
    });
    req.studiesDbMetadata.studies.push({
        id: NO_CDM_ID,
        schemaOption: "no_cdm",
        databaseName: null,
        schemaName: null,
    });
    return req;
};

for (const path of [`${RESULTS}/person`, `${RESULTS}/condition/40481087`]) {
    Deno.test(`a No CDM dataset can read its uploaded results: ${path}`, async () => {
        await withPortalStub(async (urls) => {
            const req = noCdmReq(path);

            assertEquals(await run(req), undefined);
            assertEquals(
                req.dbCredentials.studyAnalyticsCredential.cacheId,
                NO_CDM_CACHE
            );
            assertEquals(urls.length, 0);
        });
    });
}

Deno.test("a non-OMOP HANA dataset reads uploads from its cache and the rest from HANA", async () => {
    await withPortalStub(async () => {
        const read = async (path: string) => {
            const req = noCdmReq(path);
            Object.assign(req.studiesDbMetadata.studies.at(-1), {
                schemaOption: "existing_cdm",
                type: "hana__non_omop",
                databaseName: "db",
                databaseCode: "db",
                schemaName: "s",
            });
            assertEquals(await run(req), undefined);
            return req.dbCredentials.studyAnalyticsCredential.cacheId;
        };
        assertEquals(await read(`${RESULTS}/person`), NO_CDM_CACHE);
        assertEquals(await read(`${SERVICES}/cohort`), "db");
    });
});

for (const [method, path] of [
    ["GET", `${SERVICES}/cohort`],
    ["POST", `${SERVICES}/cohort`],
    ["GET", `${SERVICES}/cohort-definition`],
    ["GET", `${SERVICES}/userStudies`],
    ["GET", `${SERVICES}/population/json/patientcount`],
    ["GET", `${SERVICES}/dataset-filter/filter-scopes`],
    ["POST", `${RESULTS}/person`],
    ["GET", `${RESULTS}/person/../../../../../cohort`],
    ["GET", `${RESULTS}/condition/1%20or%201=1`],
    ["GET", `${SERVICES}/data-characterization/${NO_CDM_CACHE}/v/demo_cdm/person`],
    ["GET", `${SERVICES}/data-characterization/other_cache/v/dc_results/person`],
]) {
    Deno.test(`a No CDM dataset is refused: ${method} ${path}`, async () => {
        const req = noCdmReq(path, method);
        const err = (await run(req)) as { statusCode?: number };

        assertEquals(err?.statusCode, 400);
        assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
    });
}
