import { assert, assertEquals, assertStringIncludes } from "@std/assert";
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

// Records what the middleware sends when it answers the request itself.
const runWithResponse = async (req: any) => {
    const sent: { status?: number; body?: any } = {};
    let nextCalled = false;
    const res = {
        status(code: number) {
            sent.status = code;
            return this;
        },
        json(body: unknown) {
            sent.body = body;
            return this;
        },
    };
    await studyDbCredentialMiddleware(req, res, () => {
        nextCalled = true;
    });
    return { sent, nextCalled };
};

const noCdmStudy = {
    id: "no-cdm-dataset",
    tokenStudyCode: "no-cdm-token",
    databaseName: null,
    databaseCode: null,
    schemaName: null,
    vocabSchemaName: null,
    resultsSchemaName: null,
    dialect: null,
    cacheId: null,
};

Deno.test("answers 400 with a code for a dataset without a CDM", async () => {
    await withPortalStub(async (urls) => {
        for (const overrides of [
            { query: { datasetId: "no-cdm-dataset" } },
            { body: { datasetId: "no-cdm-dataset" } },
            { query: { datasetId: "no-cdm-token" } },
        ]) {
            const req = makeReq(overrides);
            req.studiesDbMetadata.studies.push(noCdmStudy);
            const { sent, nextCalled } = await runWithResponse(req);

            assertEquals(sent.status, 400);
            assertEquals(sent.body.code, "DATASET_HAS_NO_CDM");
            assertEquals(sent.body.message, "This dataset has no CDM.");
            assertEquals(nextCalled, false);
            assertEquals(req.dbCredentials.studyAnalyticsCredential, undefined);
        }
        assertEquals(urls.length, 0);
    });
});

Deno.test(
    "still reports a dataset with a schema but no database as an error",
    async () => {
        const req = makeReq({ query: { datasetId: "broken-dataset" } });
        req.studiesDbMetadata.studies.push({
            ...noCdmStudy,
            id: "broken-dataset",
            schemaName: "cdm",
        });
        const err = await run(req);

        assert(err instanceof Error);
        assertStringIncludes(err.message, "databaseName is empty");
    }
);
