import * as assert from "@std/assert";
import { FilterScopeQueryBuilder } from "./filter-scope-query-builder.ts";
import { FilterQueryBuilder } from "./query-builder.ts";
import {
    translateHanaToDuckdb,
    translateHanaToPostgres,
} from "../../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
import { loadSqlRenderRs } from "../../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";

async function inMode<T>(mode: string | undefined, body: () => T): Promise<T> {
    const previous = Deno.env.get("SQL_TRANSLATOR");
    if (mode === undefined) Deno.env.delete("SQL_TRANSLATOR");
    else Deno.env.set("SQL_TRANSLATOR", mode);
    try {
        if (mode && mode !== "legacy") await loadSqlRenderRs();
        return body();
    } finally {
        if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
        else Deno.env.set("SQL_TRANSLATOR", previous);
    }
}

const schemas = ["cdm_a", "cdm_b"];
const filterParams = {
    age: { gte: 18, lte: 65 },
    obsYr: { gte: 2010, lte: 2020 },
    minObsMth: 12,
    domains: ["conditionOccurrence", "drugExposure"],
};
const PG_CURRENT_YEAR = "CAST(to_char(now(),'YYYY') AS INT)";

const scopeQuery = (dialect: string) =>
    // deno-lint-ignore no-explicit-any
    new FilterScopeQueryBuilder(dialect as any, schemas).build();
const filterQuery = (dialect: string) =>
    // deno-lint-ignore no-explicit-any
    new FilterQueryBuilder(dialect as any, schemas, filterParams).build();

Deno.test("dataset filter: legacy and shadow keep the PostgreSQL current year and no FROM DUMMY", async () => {
    const hanaScope = await inMode("sqlrender-rs", () => scopeQuery("postgresql"));
    const hanaFilter = await inMode("sqlrender-rs", () => filterQuery("postgresql"));
    for (const mode of [undefined, "legacy", "shadow"]) {
        const scope = await inMode(mode, () => scopeQuery("postgresql"));
        const filter = await inMode(mode, () => filterQuery("postgresql"));
        // Only the dialect branch differs from the HANA form.
        assert.assertEquals(scope, hanaScope.replaceAll("YEAR(CURRENT_DATE)", PG_CURRENT_YEAR));
        assert.assertStringIncludes(scope, PG_CURRENT_YEAR);
        assert.assertEquals(filter, hanaFilter.replaceAll(" FROM DUMMY", ""));
        assert.assertFalse(filter.includes("DUMMY"));
    }
});

Deno.test("dataset filter: the regex translator does not reproduce the PostgreSQL branch from the HANA form", async () => {
    const hanaScope = await inMode("sqlrender-rs", () => scopeQuery("postgresql"));
    const hanaFilter = await inMode("sqlrender-rs", () => filterQuery("postgresql"));
    await inMode("legacy", () => {
        const pg = (sql: string) => translateHanaToPostgres(sql, "cdm", "vocab", "results", []);
        assert.assertNotEquals(pg(hanaScope), pg(scopeQuery("postgresql")));
        assert.assertNotEquals(pg(hanaFilter), pg(filterQuery("postgresql")));
    });
});

// The dataset filter runs on the PostgreSQL connection and, for other non-HANA datasets, on
// DuckDB (datasetFilter.ts), so the real vendored translator is checked for both.
const translators = {
    duckdb: translateHanaToDuckdb,
    postgresql: translateHanaToPostgres,
} as const;

Deno.test("dataset filter: sqlrender-rs mode writes the current year in HANA and translates it per target", async () => {
    await inMode("sqlrender-rs", () => {
        const scope = scopeQuery("postgresql");
        assert.assertEquals(scope.match(/YEAR\(CURRENT_DATE\)/g)?.length, 2);
        const currentYear = {
            duckdb: "YEAR(CURRENT_DATE)",
            postgresql: "CAST(EXTRACT(YEAR FROM CURRENT_DATE) AS INT)",
        };
        for (const target of ["duckdb", "postgresql"] as const) {
            const sql = translators[target](scope, "cdm", "vocab", "results", []);
            assert.assert(sql.startsWith(`SELECT ${currentYear[target]} - CAST(`), sql);
            assert.assertEquals(
                sql.split(`, ${currentYear[target]} - CAST(`).length,
                2,
                sql
            );
        }
        assert.assertFalse(
            translators.postgresql(scope, "cdm", "vocab", "results", []).includes("YEAR(")
        );
    });
});

Deno.test("dataset filter: sqlrender-rs mode writes FROM DUMMY and translates it per target", async () => {
    await inMode("sqlrender-rs", () => {
        const filter = new FilterQueryBuilder("postgresql", schemas, {
            domains: ["death"],
        }).build();
        assert.assertStringIncludes(filter, "FROM DUMMY");
        const expected = schemas
            .map(
                (schema) =>
                    `SELECT '${schema}' AS "schema_name", (SELECT ar.count_value FROM ${schema}.achilles_results AS ar WHERE ar.analysis_id = 1) AS "total_subjects", CASE WHEN EXISTS(SELECT ar.stratum_1 FROM ${schema}.achilles_results AS ar WHERE ar.analysis_id = 500) THEN TRUE ELSE FALSE END AS "has_death" FROM (SELECT 'X' AS DUMMY) AS DUMMY`
            )
            .join(" UNION ALL ");
        for (const target of ["duckdb", "postgresql"] as const) {
            assert.assertEquals(
                translators[target](filter, "cdm", "vocab", "results", []),
                expected,
                target
            );
        }
    });
});

Deno.test("dataset filter: a HANA dataset always gets the HANA form", async () => {
    await inMode(undefined, () => {
        assert.assertStringIncludes(scopeQuery("hana"), "YEAR(CURRENT_DATE)");
        assert.assertStringIncludes(filterQuery("hana"), "FROM DUMMY");
    });
});

Deno.test("dataset filter: an unknown dialect still fails in legacy mode", async () => {
    await inMode(undefined, () => {
        assert.assertThrows(() => scopeQuery("bigquery"), Error, "Invalid dialect");
    });
});
