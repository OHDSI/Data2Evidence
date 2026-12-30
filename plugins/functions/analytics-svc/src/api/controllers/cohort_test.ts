import * as assert from "@std/assert";
import { DATAMART_CASES } from "../../../../_shared/testing/webapi-datamart-cases.ts";

// The modules below use the Trex runtime global, and the controller reads it as
// it is loaded, so they are imported only after it exists.
// deno-lint-ignore no-explicit-any
(globalThis as any).Trex = { tokioChannel: () => ({}) };
const { checkIfSchemaCanMaterializeCohort } = await import("./cohort.ts");
const { default: PortalServerAPI } = await import("../PortalServerAPI.ts");
const { CohortEndpoint } = await import("../../mri/endpoint/CohortEndpoint.ts");
const { env } = await import("../../env.ts");
// The service fills env at start-up. The portal client only needs its route.
env.SERVICE_ROUTES = { portalServer: "http://portal" };

for (const c of DATAMART_CASES) {
    // Only a row that writes into its parent's results schema has to read the parent.
    const fetchesParent =
        !c.isDatamart &&
        c.dataset.type !== "webapi" &&
        !!c.dataset.sourceDatasetId;

    Deno.test(`cohort endpoints read the parent dataset=${fetchesParent}: ${c.name}`, async () => {
        const parentFetches: string[] = [];
        const getStudy = PortalServerAPI.prototype.getStudy;
        const createCohortEndpoint = CohortEndpoint.createCohortEndpoint;
        PortalServerAPI.prototype.getStudy = (id: string) => {
            parentFetches.push(id);
            return Promise.resolve({ resultsSchemaName: "PARENT_RESULTS" });
        };
        let sourceSchema: unknown;
        CohortEndpoint.createCohortEndpoint = (...args: unknown[]) => {
            sourceSchema = args[6];
            return Promise.resolve({
                checkIfSchemaCanMaterializeCohort: () => Promise.resolve(true),
            } as never);
        };
        try {
            const statuses: number[] = [];
            const res = {
                status: (code: number) => {
                    statuses.push(code);
                    return res;
                },
                send: () => res,
            };
            await checkIfSchemaCanMaterializeCohort(
                {
                    dbConnections: { analyticsConnection: {} },
                    dbCredentials: { studyAnalyticsCredential: {} },
                    selectedstudyDbMetadata: {
                        type: c.dataset.type,
                        resultsSchemaName: "OWN_RESULTS",
                        sourceStudyId: c.dataset.sourceDatasetId,
                    },
                } as never,
                res as never
            );

            assert.assertEquals(statuses, [200]);
            assert.assertEquals(
                parentFetches,
                fetchesParent ? [c.dataset.sourceDatasetId] : []
            );
            assert.assertEquals(
                sourceSchema,
                fetchesParent ? "PARENT_RESULTS" : ""
            );
        } finally {
            PortalServerAPI.prototype.getStudy = getStudy;
            CohortEndpoint.createCohortEndpoint = createCohortEndpoint;
        }
    });
}
