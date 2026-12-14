import * as assert from "@std/assert";
import { FilterScopeQueryBuilder } from "./filter-scope-query-builder.ts";
import { FilterQueryBuilder } from "./query-builder.ts";
import { translateHanaToPostgres } from "../../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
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

Deno.test("dataset filter: sqlrender-rs mode writes HANA and translates it for PostgreSQL", async () => {
    await inMode("sqlrender-rs", () => {
        const scope = scopeQuery("postgresql");
        const filter = filterQuery("postgresql");
        assert.assertStringIncludes(scope, "YEAR(CURRENT_DATE)");
        assert.assertStringIncludes(filter, "FROM DUMMY");
        for (const sql of [scope, filter]) {
            const pg = translateHanaToPostgres(sql, "cdm", "vocab", "results", []);
            assert.assertFalse(/FROM DUMMY|YEAR\(CURRENT_DATE\)/.test(pg), pg);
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
