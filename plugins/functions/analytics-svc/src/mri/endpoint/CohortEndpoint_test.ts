import * as assert from "@std/assert";
import { QueryObject as qo } from "@alp/alp-base-utils";
import { CohortEndpoint, isWebApiDatamart } from "./CohortEndpoint.ts";
import { DATAMART_CASES } from "../../../../_shared/testing/webapi-datamart-cases.ts";
import type { CohortDefinitionTableType } from "../../types.ts";
import {
    translateHanaToDuckdb,
    translateHanaToPostgres,
} from "../../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
import { loadSqlRenderRs } from "../../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";

type FormattedQuery = {
    queryString?: string;
    parameterPlaceholders?: { key: string; value: unknown; type: string }[];
};

const QueryObject = qo.QueryObject;
const SCHEMA = "CDM_RESULTS";

// The creationTimestamp is an old date. The update must not use it.
const cohortDefinition: CohortDefinitionTableType = {
    id: 42,
    name: "My cohort",
    description: "A description",
    creationTimestamp: "2000-01-01",
    definitionTypeConceptId: "0",
    subjectConceptId: 0,
    syntax: '{"datasetId":"dataset-1","bookmarkId":"bmk-1"}',
};

const today = () => new Date().toISOString().split("T")[0];

// The UPDATE statement without COHORT_INITIATION_DATE.
const updateQueryStringWithoutDate = `
        UPDATE $$COHORT_SCHEMA$$.COHORT_DEFINITION SET (
            COHORT_DEFINITION_NAME,
            COHORT_DEFINITION_DESCRIPTION,
            DEFINITION_TYPE_CONCEPT_ID,
            COHORT_DEFINITION_SYNTAX,
            SUBJECT_CONCEPT_ID
            )
        = (%s, %s, %s, %s, %s)
        WHERE COHORT_DEFINITION_ID = %s`;

// QueryObject.format gives each parameter a random GUID key.
// Replace each key with its position so that the test can compare queries.
const normalize = (query: FormattedQuery) => {
    let queryString = query.queryString ?? "";
    const parameters = (query.parameterPlaceholders ?? []).map(
        (p, index) => {
            queryString = queryString.replace(p.key, `{p${index}}`);
            return { value: p.value, type: p.type };
        }
    );
    return { queryString, parameters };
};

// An endpoint without a database connection. The stub records each query.
const createEndpoint = (result: unknown = {}) => {
    const executed: { query: FormattedQuery; isWriteAction: boolean }[] = [];
    // deno-lint-ignore no-explicit-any
    const endpoint = new (CohortEndpoint as any)(
        {},
        SCHEMA,
        "postgresql",
        "db-code",
        "dataset-type"
    );
    // deno-lint-ignore require-await
    endpoint.executeCohortQuery = async (
        query: FormattedQuery,
        isWriteAction = false
    ) => {
        executed.push({ query, isWriteAction });
        return result;
    };
    return { endpoint: endpoint as CohortEndpoint, executed };
};

Deno.test("updateCohortDefinitionToDb without updateInitiationDate does not set COHORT_INITIATION_DATE", async () => {
    const { endpoint, executed } = createEndpoint();

    await endpoint.updateCohortDefinitionToDb(cohortDefinition);

    assert.assertEquals(executed.length, 1);
    assert.assertEquals(executed[0].isWriteAction, true);
    const actual = normalize(executed[0].query);
    assert.assertFalse(actual.queryString.includes("COHORT_INITIATION_DATE"));
    const expected = normalize(
        QueryObject.format(
            updateQueryStringWithoutDate,
            cohortDefinition.name,
            cohortDefinition.description,
            cohortDefinition.definitionTypeConceptId,
            cohortDefinition.syntax,
            cohortDefinition.subjectConceptId,
            cohortDefinition.id
        )
    );
    assert.assertEquals(actual, expected);
});

Deno.test("updateCohortDefinitionToDb with updateInitiationDate false does not set COHORT_INITIATION_DATE", async () => {
    const withoutArgument = createEndpoint();
    const withFalse = createEndpoint();

    await withoutArgument.endpoint.updateCohortDefinitionToDb(cohortDefinition);
    await withFalse.endpoint.updateCohortDefinitionToDb(cohortDefinition, false);

    assert.assertEquals(
        normalize(withFalse.executed[0].query),
        normalize(withoutArgument.executed[0].query)
    );
});

Deno.test("updateCohortDefinitionToDb with updateInitiationDate sets COHORT_INITIATION_DATE to the current date", async () => {
    const { endpoint, executed } = createEndpoint();

    const before = today();
    await endpoint.updateCohortDefinitionToDb(cohortDefinition, true);
    const after = today();

    assert.assertEquals(executed.length, 1);
    assert.assertEquals(executed[0].isWriteAction, true);
    const actual = normalize(executed[0].query);
    assert.assertEquals(
        actual.queryString,
        `
        UPDATE $$COHORT_SCHEMA$$.COHORT_DEFINITION SET (
            COHORT_DEFINITION_NAME,
            COHORT_DEFINITION_DESCRIPTION,
            DEFINITION_TYPE_CONCEPT_ID,
            COHORT_DEFINITION_SYNTAX,
            SUBJECT_CONCEPT_ID,
            COHORT_INITIATION_DATE
            )
        = ({p0}, {p1}, {p2}, {p3}, {p4}, {p5})
        WHERE COHORT_DEFINITION_ID = {p6}`
    );

    // The date can change between "before" and "after" at midnight UTC.
    // Then the test accepts either date.
    const date = actual.parameters[5].value;
    assert.assert(
        date === before || date === after,
        `expected ${before} or ${after}, got ${date}`
    );
    assert.assertNotEquals(date, cohortDefinition.creationTimestamp);

    // The date uses the same "text" type as the INSERT in saveCohortDefinitionToDb.
    assert.assertEquals(actual.parameters, [
        { value: cohortDefinition.name, type: "text" },
        { value: cohortDefinition.description, type: "text" },
        { value: cohortDefinition.definitionTypeConceptId, type: "text" },
        { value: cohortDefinition.syntax, type: "text" },
        { value: cohortDefinition.subjectConceptId, type: "text" },
        { value: date, type: "text" },
        { value: cohortDefinition.id, type: "text" },
    ]);
});

// The endpoint only routes writes for a trex connection, which it detects by
// the connection's class name.
class TrexConnection {}

// A query whose execution records the SQL it would run.
const createRecordingQuery = (queryString: string, ran: string[]) => {
    class RecordingQuery {
        queryString = queryString;
        // deno-lint-ignore require-await
        async executeQueryOnWriteConnection() {
            ran.push(this.queryString);
            return {};
        }
    }
    return new RecordingQuery();
};

const INSERT_COHORT = "INSERT INTO $$COHORT_SCHEMA$$.COHORT VALUES (1)";

const createTrexEndpoint = (isDatamart: boolean) =>
    // deno-lint-ignore no-explicit-any
    new (CohortEndpoint as any)(
        new TrexConnection(),
        SCHEMA,
        "postgresql",
        "db-code",
        "omop",
        "PARENT_RESULTS",
        isDatamart
    );

for (const c of DATAMART_CASES) {
    Deno.test(`isWebApiDatamart: ${c.name} -> ${c.isDatamart}`, () => {
        assert.assertEquals(
            isWebApiDatamart(c.dataset.type, c.parent?.type),
            c.isDatamart
        );
    });
}

Deno.test("isWebApiDatamart: a non-omop child of a webapi parent is not a data mart", () => {
    assert.assertEquals(isWebApiDatamart("source", "webapi"), false);
    assert.assertEquals(isWebApiDatamart("webapi", "webapi"), false);
});

Deno.test("a write on a data mart runs only against its own cache, never the parent's database", async () => {
    const ran: string[] = [];
    const endpoint = createTrexEndpoint(true);

    await endpoint.executeCohortQuery(
        createRecordingQuery(INSERT_COHORT, ran),
        true
    );

    assert.assertEquals(ran, [`INSERT INTO ${SCHEMA}.COHORT VALUES (1)`]);
    assert.assertFalse(ran.some((sql) => sql.includes("__srcdb")));
});

Deno.test("a write on a non-data-mart dataset is also cloned to the source database", async () => {
    const ran: string[] = [];
    const endpoint = createTrexEndpoint(false);

    await endpoint.executeCohortQuery(
        createRecordingQuery(INSERT_COHORT, ran),
        true
    );

    assert.assertEquals(ran, [
        "INSERT INTO db-code__srcdb.PARENT_RESULTS.COHORT VALUES (1)",
        `INSERT INTO ${SCHEMA}.COHORT VALUES (1)`,
    ]);
});

Deno.test("a write on a webapi dataset still goes only to the source database", async () => {
    const ran: string[] = [];
    // deno-lint-ignore no-explicit-any
    const endpoint = new (CohortEndpoint as any)(
        new TrexConnection(),
        SCHEMA,
        "postgresql",
        "db-code",
        "webapi",
        ""
    );

    await endpoint.executeCohortQuery(
        createRecordingQuery(INSERT_COHORT, ran),
        true
    );

    assert.assertEquals(ran, [
        `INSERT INTO db-code__srcdb.${SCHEMA}.COHORT VALUES (1)`,
    ]);
});

// ---- TO_NVARCHAR/TO_DATE vs ANSI casts, by SQL_TRANSLATOR -------------------------------------

async function withTranslator(mode: string | undefined, body: () => Promise<void>) {
    const previous = Deno.env.get("SQL_TRANSLATOR");
    if (mode === undefined) Deno.env.delete("SQL_TRANSLATOR");
    else Deno.env.set("SQL_TRANSLATOR", mode);
    try {
        if (mode !== "legacy") await loadSqlRenderRs();
        await body();
    } finally {
        if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
        else Deno.env.set("SQL_TRANSLATOR", previous);
    }
}

// The filters that go through toDate and toText.
const castFilterQuery = async () => {
    const { endpoint, executed } = createEndpoint({ data: [] });
    await endpoint.queryCohorts({ DATE: "2020-01-01" }, undefined, undefined, true);
    await endpoint.queryCohorts(
        { SYNTAX: { datasetId: "dataset-1" } },
        undefined,
        undefined,
        true
    );
    return executed.map((e) => normalize(e.query).queryString);
};

// The SQL the casts produced before the gate, on a non-HANA dataset.
const ansiCast = {
    date: "WHERE CAST(cd.COHORT_INITIATION_DATE AS DATE) = CAST({p0} AS DATE)",
    description:
        "CAST(COHORT_DEFINITION_DESCRIPTION AS VARCHAR) AS COHORT_DEFINITION_DESCRIPTION",
    syntax: "WHERE CAST(cd.COHORT_DEFINITION_SYNTAX AS VARCHAR) LIKE {p0}",
};

Deno.test("cohort casts: legacy and shadow keep the ANSI casts, so the translated SQL is unchanged", async () => {
    for (const mode of ["legacy", "shadow"]) {
        await withTranslator(mode, async () => {
            const [byDate, bySyntax] = await castFilterQuery();
            assert.assertStringIncludes(byDate, ansiCast.date);
            assert.assertStringIncludes(byDate, ansiCast.description);
            assert.assertStringIncludes(bySyntax, ansiCast.syntax);
            assert.assertFalse(/TO_NVARCHAR|TO_DATE/.test(byDate + bySyntax));
        });
    }
});

Deno.test("cohort casts: the regex translator would break the HANA form", async () => {
    await withTranslator("legacy", async () => {
        assert.assertEquals(
            translateHanaToDuckdb(
                "WHERE TO_DATE(cd.COHORT_INITIATION_DATE) = TO_DATE(%s)",
                "cdm",
                "vocab",
                "results",
                []
            ),
            "WHERE cd::date = $1::date"
        );
    });
});

Deno.test("cohort casts: sqlrender-rs mode writes TO_NVARCHAR and TO_DATE and translates them", async () => {
    await withTranslator("sqlrender-rs", async () => {
        const [byDate, bySyntax] = await castFilterQuery();
        assert.assertStringIncludes(
            byDate,
            "WHERE TO_DATE(cd.COHORT_INITIATION_DATE) = TO_DATE({p0})"
        );
        assert.assertStringIncludes(
            byDate,
            "TO_NVARCHAR(COHORT_DEFINITION_DESCRIPTION) AS COHORT_DEFINITION_DESCRIPTION"
        );
        assert.assertStringIncludes(
            bySyntax,
            "WHERE TO_NVARCHAR(cd.COHORT_DEFINITION_SYNTAX) LIKE {p0}"
        );
        // The real vendored translator, both targets the cohort endpoint reaches.
        const translated = (sql: string, target: "duckdb" | "postgresql") => {
            const hana = sql
                .replace("{p0}", "?")
                .replaceAll("$$COHORT_SCHEMA$$", SCHEMA);
            const translate =
                target === "duckdb" ? translateHanaToDuckdb : translateHanaToPostgres;
            return translate(hana, "cdm", "vocab", "results", [
                { value: "x", type: "text" },
            ]);
        };
        const expected = (where: string) =>
            `WITH filtered_cd AS (SELECT COHORT_DEFINITION_ID, COHORT_DEFINITION_NAME, CAST(COHORT_DEFINITION_DESCRIPTION AS VARCHAR) AS COHORT_DEFINITION_DESCRIPTION, COHORT_INITIATION_DATE, CAST(COHORT_DEFINITION_SYNTAX AS VARCHAR) AS COHORT_DEFINITION_SYNTAX FROM ${SCHEMA}.COHORT_DEFINITION AS cd WHERE ${where}), counts AS (SELECT c.COHORT_DEFINITION_ID, COUNT(DISTINCT c.SUBJECT_ID) AS count FROM ${SCHEMA}.COHORT AS c INNER JOIN filtered_cd AS cd ON cd.COHORT_DEFINITION_ID = c.COHORT_DEFINITION_ID GROUP BY c.COHORT_DEFINITION_ID) SELECT cd.COHORT_DEFINITION_ID AS "COHORT_DEFINITION_ID", cd.COHORT_DEFINITION_NAME AS "COHORT_DEFINITION_NAME", cd.COHORT_DEFINITION_DESCRIPTION AS "COHORT_DEFINITION_DESCRIPTION", cd.COHORT_INITIATION_DATE AS "COHORT_INITIATION_DATE", cd.COHORT_DEFINITION_SYNTAX AS "COHORT_DEFINITION_SYNTAX", COALESCE(c.count, 0) AS "count" FROM filtered_cd AS cd LEFT JOIN counts AS c ON cd.COHORT_DEFINITION_ID = c.COHORT_DEFINITION_ID`;
        for (const target of ["duckdb", "postgresql"] as const) {
            assert.assertEquals(
                translated(byDate, target),
                expected("CAST(cd.COHORT_INITIATION_DATE AS DATE) = CAST($1 AS DATE)"),
                target
            );
            assert.assertEquals(
                translated(bySyntax, target),
                expected("CAST(cd.COHORT_DEFINITION_SYNTAX AS VARCHAR) LIKE $1"),
                target
            );
        }
    });
});

Deno.test("cohort casts: a HANA dataset always gets TO_NVARCHAR and TO_DATE", async () => {
    await withTranslator("legacy", async () => {
        const executed: FormattedQuery[] = [];
        // deno-lint-ignore no-explicit-any
        const endpoint = new (CohortEndpoint as any)({}, SCHEMA, "hana", "db-code", "dataset-type");
        // deno-lint-ignore require-await
        endpoint.executeCohortQuery = async (query: FormattedQuery) => {
            executed.push(query);
            return { data: [] };
        };
        await endpoint.queryCohorts({ DATE: "2020-01-01" }, undefined, undefined, true);
        assert.assertStringIncludes(
            normalize(executed[0]).queryString,
            "WHERE TO_DATE(cd.COHORT_INITIATION_DATE) = TO_DATE({p0})"
        );
    });
});

const createEndpointWithIdSequence = (next: () => Promise<number>) => {
    const { endpoint, executed } = createEndpoint();
    // deno-lint-ignore no-explicit-any
    (endpoint as any).cohortIdSequence = { next };
    return { endpoint, executed };
};

Deno.test("saveCohortDefinitionToDb inserts and returns the id from the sequence", async () => {
    const { endpoint, executed } = createEndpointWithIdSequence(() =>
        Promise.resolve(61)
    );

    const id = await endpoint.saveCohortDefinitionToDb(cohortDefinition);

    assert.assertEquals(id, 61);
    assert.assertEquals(executed.length, 1);
    assert.assertEquals(executed[0].isWriteAction, true);
    const insert = normalize(executed[0].query);
    assert.assertStringIncludes(
        insert.queryString,
        "INSERT INTO $$COHORT_SCHEMA$$.COHORT_DEFINITION"
    );
    assert.assertEquals(insert.parameters[0].value, 61);
});

Deno.test("saveCohortDefinitionToDb writes nothing when the sequence fails", async () => {
    const { endpoint, executed } = createEndpointWithIdSequence(() =>
        Promise.reject(new Error("permission denied"))
    );

    await assert.assertRejects(
        () => endpoint.saveCohortDefinitionToDb(cohortDefinition),
        Error,
        "permission denied"
    );
    assert.assertEquals(executed.length, 0);
});
