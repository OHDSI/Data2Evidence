import * as assert from "@std/assert";
import { QueryObject as qo } from "@alp/alp-base-utils";
import { CohortEndpoint } from "./CohortEndpoint.ts";
import type { CohortDefinitionTableType } from "../../types.ts";

// The cohort schema used to be written into the SQL as a name, and executeCohortQuery found it
// again with a regex. These tests check that the `$$COHORT_SCHEMA$$` placeholder hands every
// connection the same SQL as that regex did.

const SOURCE_SCHEMA = "SRC_RESULTS";
const DATABASE_CODE = "db1";

// The previous resolution, verbatim.
function previousReplaceSchemaAlias(sql: string, schema: string) {
    sql = sql.replace(/\$\$SCHEMA\$\$\.COHORT/g, `${schema}.COHORT`);
    sql = sql.replace(/\$\$SCHEMA\$\$\.COHORT_DEFINITION/g, `${schema}.COHORT_DEFINITION`);
    sql = sql.replace(/\$\$RESULT_SCHEMA\$\$/g, `${schema}`);
    return sql;
}

function previousToSource(sql: string, schema: string, target: string) {
    sql = sql.replace(
        new RegExp(`${schema}\\.COHORT\\b`, "gi"),
        `${DATABASE_CODE}__srcdb.${target}.COHORT`
    );
    return sql.replace(
        new RegExp(`${schema}\\.COHORT_DEFINITION\\b`, "gi"),
        `${DATABASE_CODE}__srcdb.${target}.COHORT_DEFINITION`
    );
}

type Setup = { trex: boolean; dialect: string; datasetType: string; schema: string };

/** The statements the previous executeCohortQuery sent for `sql` (with the schema written in). */
function previousStatements(sql: string, isWriteAction: boolean, setup: Setup): string[] {
    const schema = setup.schema;
    if (setup.trex && setup.dialect !== "bigquery") {
        if (setup.datasetType === "webapi") return [previousToSource(sql, schema, schema)];
        return isWriteAction ? [previousToSource(sql, schema, SOURCE_SCHEMA), sql] : [sql];
    }
    return [sql];
}

class TrexConnection {}

const SCHEMA = "CDM_RESULTS";
const setups: Setup[] = [
    { trex: true, dialect: "postgresql", datasetType: "omop", schema: SCHEMA },
    { trex: true, dialect: "postgresql", datasetType: "webapi", schema: SCHEMA },
    { trex: true, dialect: "bigquery", datasetType: "omop", schema: SCHEMA },
    { trex: false, dialect: "hana", datasetType: "omop", schema: SCHEMA },
    // A lower-case schema: the previous regex matched it case-insensitively.
    { trex: true, dialect: "postgresql", datasetType: "omop", schema: "cdm_results" },
    { trex: true, dialect: "postgresql", datasetType: "webapi", schema: "cdm_results" },
];

// Records what reaches the connection, and what executeCohortQuery was given.
async function run(setup: Setup, body: (endpoint: CohortEndpoint) => Promise<unknown>) {
    const proto = qo.QueryObject.prototype as unknown as Record<string, unknown>;
    const saved = {
        executeQuery: proto.executeQuery,
        executeQueryOnWriteConnection: proto.executeQueryOnWriteConnection,
    };
    const sent: string[] = [];
    const record = function (this: { queryString: string }) {
        sent.push(this.queryString);
        return Promise.resolve({ data: [] });
    };
    proto.executeQuery = record;
    proto.executeQueryOnWriteConnection = record;
    const given: { sql: string; isWriteAction: boolean }[] = [];
    try {
        // deno-lint-ignore no-explicit-any
        const endpoint = new (CohortEndpoint as any)(
            setup.trex ? new TrexConnection() : {},
            setup.schema,
            setup.dialect,
            DATABASE_CODE,
            setup.datasetType,
            SOURCE_SCHEMA
        );
        const execute = endpoint.executeCohortQuery.bind(endpoint);
        endpoint.executeCohortQuery = (query: { queryString: string }, isWriteAction = false) => {
            given.push({ sql: query.queryString, isWriteAction });
            return execute(query, isWriteAction);
        };
        await body(endpoint).catch(() => undefined);
    } finally {
        Object.assign(proto, saved);
    }
    return { sent, given };
}

const definition: CohortDefinitionTableType = {
    id: 42,
    name: "name",
    description: "description",
    creationTimestamp: "2000-01-01",
    definitionTypeConceptId: "0",
    subjectConceptId: 0,
    syntax: "{}",
};

const endpointCalls: [string, (e: CohortEndpoint) => Promise<unknown>][] = [
    ["queryCohorts", (e) => e.queryCohorts({ ID: 1 }, 10, 5, true)],
    ["queryCohortDefinitionCount", (e) => e.queryCohortDefinitionCount({})],
    ["getCohortDefinition", (e) => e.getCohortDefinition("1")],
    ["saveCohortDefinitionToDb", (e) => e.saveCohortDefinitionToDb(definition)],
    ["updateCohortDefinitionToDb", (e) => e.updateCohortDefinitionToDb(definition)],
    ["renameCohortDefinitionToDb", (e) => e.renameCohortDefinitionToDb(1, "n")],
    ["deleteCohortDefinitionFromDb", (e) => e.deleteCohortDefinitionFromDb(1)],
    ["deleteCohortFromDb", (e) => e.deleteCohortFromDb(1)],
    ["queryPatientIds", (e) => e.queryPatientIds("1")],
    ["queryCohortDefinitionId", (e) => e.queryCohortDefinitionId(definition)],
];

for (const setup of setups) {
    const label = `${setup.dialect}/${setup.datasetType}${setup.trex ? "/trex" : ""}/${setup.schema}`;

    Deno.test(`cohort schema placeholder (${label}): the endpoint's statements reach the connection as before`, async () => {
        for (const [name, call] of endpointCalls) {
            const { sent, given } = await run(setup, call);
            assert.assert(given.length > 0, name);
            const expected = given.flatMap(({ sql, isWriteAction }) =>
                previousStatements(sql.replaceAll("$$COHORT_SCHEMA$$", setup.schema), isWriteAction, setup)
            );
            assert.assertEquals(sent, expected, name);
            assert.assertFalse(sent.some((s) => s.includes("$$")), name);
        }
    });

    Deno.test(`cohort schema placeholder (${label}): a query-gen cohort insert reaches the connection as before`, async () => {
        const insert =
            "INSERT INTO $$SCHEMA$$.COHORT (COHORT_DEFINITION_ID, SUBJECT_ID) " +
            "SELECT d.COHORT_DEFINITION_ID, p.person_id FROM $$SCHEMA$$.person p " +
            "JOIN $$SCHEMA$$.cohort c ON c.subject_id = p.person_id " +
            "JOIN $$RESULT_SCHEMA$$.cohort_definition d ON d.cohort_definition_id = c.cohort_definition_id " +
            "WHERE d.COHORT_DEFINITION_ID IN (SELECT COHORT_DEFINITION_ID FROM $$SCHEMA$$.COHORT_DEFINITION) " +
            "AND p.person_id NOT IN (SELECT SUBJECT_ID FROM $$SCHEMA$$.COHORTX)";
        const { sent } = await run(setup, (e) =>
            e.saveCohortToDb(1, {} as never, { queryString: insert, parameterPlaceholders: [] } as never)
        );
        assert.assertEquals(
            sent,
            previousStatements(previousReplaceSchemaAlias(insert, setup.schema), true, setup)
        );
    });
}

Deno.test("cohort schema placeholder: the write-through names the source catalog and schema", async () => {
    const { sent } = await run(setups[0], (e) => e.deleteCohortFromDb(7));
    assert.assertEquals(sent.length, 2);
    assert.assertStringIncludes(sent[0], `DELETE FROM ${DATABASE_CODE}__srcdb.${SOURCE_SCHEMA}.COHORT WHERE`);
    assert.assertStringIncludes(sent[1], `DELETE FROM ${SCHEMA}.COHORT WHERE`);
});

Deno.test("cohort schema placeholder: a streamed cohort insert is translated as before", async () => {
    const insert =
        "INSERT INTO $$SCHEMA$$.COHORT SELECT 1, p.person_id FROM $$SCHEMA$$.person p " +
        "JOIN $$RESULT_SCHEMA$$.cohort_definition d ON d.cohort_definition_id = 1";
    const translated: string[] = [];
    const connection = {
        getTranslatedSql: (sql: string) => {
            translated.push(sql);
            return sql;
        },
    };
    // deno-lint-ignore no-explicit-any
    const g = globalThis as any;
    const previousTrex = g.Trex;
    g.Trex = {
        databaseManager: () => ({ getConnection: () => ({ close: () => {} }) }),
    };
    const proto = qo.QueryObject.prototype as unknown as Record<string, unknown>;
    const executeQuery = proto.executeQuery;
    proto.executeQuery = () => Promise.resolve({ data: [{ processed_rows: 0 }] });
    try {
        // deno-lint-ignore no-explicit-any
        const endpoint = new (CohortEndpoint as any)(connection, SCHEMA, "hana", DATABASE_CODE, "omop", SOURCE_SCHEMA);
        await endpoint
            .streamCohortToDb(1, {}, { queryString: insert, parameterPlaceholders: [] }, {
                datasetId: "d",
                token: "t",
                dbCredential: { host: "h", port: 1, user: "u", password: "p", databaseName: "x" },
                auditContext: {},
            })
            .catch(() => undefined);
    } finally {
        proto.executeQuery = executeQuery;
        g.Trex = previousTrex;
    }
    assert.assertEquals(translated, [previousReplaceSchemaAlias(insert, SCHEMA)]);
});
