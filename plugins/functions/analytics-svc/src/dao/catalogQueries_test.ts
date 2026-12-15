import { assert, assertEquals } from "jsr:@std/assert@1";
import {
    schemaExistsQuery,
    schemaTablesQuery,
    tableColumnMetadataQuery,
} from "./catalogQueries.ts";
import { translateHanaToDuckdb } from "../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
import {
    flushShadowWork,
    loadSqlRenderRs,
    setTranslatorLogSink,
} from "../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";

const norm = (sql: string) => sql.replace(/\s+/g, " ").trim();
const values = (q: { params: { value: string }[] }) =>
    q.params.map((p) => p.value);

Deno.test("schemaExistsQuery on Trex looks in the source database catalog", () => {
    const q = schemaExistsQuery("trex", "DB", "S");
    assertEquals(
        norm(q.sql),
        "select schema_name as SCHEMA_NAME from information_schema.schemata where catalog_name =? and schema_name =?",
    );
    assertEquals(values(q), ["DB__srcdb", "S"]);
});

Deno.test("schemaExistsQuery on HANA reads SCHEMAS", () => {
    const q = schemaExistsQuery("hana", "DB", "S");
    assertEquals(q.sql, "SELECT SCHEMA_NAME FROM SCHEMAS WHERE SCHEMA_NAME=?");
    assertEquals(values(q), ["S"]);
});

Deno.test("schemaTablesQuery on Trex uses information_schema", () => {
    const q = schemaTablesQuery("trex", "DB", "S");
    assertEquals(
        norm(q.sql),
        "SELECT table_name as TABLE_NAME from information_schema.tables WHERE table_catalog=? AND table_schema=? AND (TABLE_NAME NOT IN ('databasechangelog', 'databasechangeloglock'));",
    );
    assertEquals(values(q), ["DB", "S"]);
});

Deno.test("schemaTablesQuery on HANA uses SYS.M_TABLES", () => {
    const q = schemaTablesQuery("hana", "DB", "S");
    assertEquals(
        norm(q.sql),
        "SELECT TABLE_NAME FROM SYS.M_TABLES WHERE SCHEMA_NAME=? AND (TABLE_NAME NOT IN ('DATABASECHANGELOG', 'DATABASECHANGELOGLOCK'));",
    );
    assertEquals(values(q), ["S"]);
});

Deno.test("tableColumnMetadataQuery on Trex binds the source catalog, schema and each table", () => {
    const q = tableColumnMetadataQuery("trex", "DB", "S", ["A", "B"]);
    assertEquals(
        norm(q.sql),
        "SELECT c.table_schema as \"SCHEMA_NAME\", c.table_name as \"TABLE_NAME\", c.column_name as \"COLUMN_NAME\", case when c.is_nullable = 'YES' then 'TRUE' else 'FALSE' end as \"IS_NULLABLE\", case when tc.constraint_type = 'PRIMARY KEY' then 'TRUE' else 'NoValue' end as \"IS_PRIMARY_KEY\", case when tc.constraint_type = 'FOREIGN KEY' then 'TRUE' else 'NoValue' end as \"IS_FOREIGN_KEY\" FROM information_schema.columns as c LEFT JOIN information_schema.key_column_usage AS kcu ON ( kcu.table_name = c.table_name AND kcu.table_catalog = c.table_catalog AND kcu.table_schema = c.table_schema AND kcu.column_name = c.column_name ) LEFT JOIN information_schema.constraint_column_usage AS ccu ON ( ccu.table_name = c.table_name AND ccu.table_catalog = c.table_catalog AND ccu.table_schema = c.table_schema AND ccu.column_name = c.column_name ) left join information_schema.table_constraints AS tc ON ( tc.constraint_name = kcu.constraint_name AND tc.table_catalog = kcu.table_catalog AND tc.table_schema = kcu.table_schema ) where c.table_catalog = ? and c.table_schema = ? and c.table_name IN (?, ?)",
    );
    assertEquals(values(q), ["DB__srcdb", "S", "A", "B"]);
    assertEquals(q.sql.match(/\?/g)?.length, q.params.length);
});

Deno.test("tableColumnMetadataQuery on HANA reads the SYS catalog", () => {
    const q = tableColumnMetadataQuery("hana", "DB", "S", ["A", "B"]);
    assertEquals(
        norm(q.sql),
        "SELECT tc.SCHEMA_NAME, tc.TABLE_NAME, tc.COLUMN_NAME, tc.IS_NULLABLE, c.IS_PRIMARY_KEY, rc.COLUMN_NAME AS IS_FOREIGN_KEY FROM SYS.TABLE_COLUMNS AS tc LEFT JOIN SYS.\"CONSTRAINTS\" AS c ON (tc.TABLE_NAME=c.TABLE_NAME AND tc.SCHEMA_NAME=c.SCHEMA_NAME AND tc.COLUMN_NAME=c.COLUMN_NAME) LEFT JOIN SYS.\"REFERENTIAL_CONSTRAINTS\" AS rc ON (tc.TABLE_NAME=rc.TABLE_NAME AND tc.SCHEMA_NAME=rc.SCHEMA_NAME AND tc.COLUMN_NAME=rc.COLUMN_NAME) WHERE tc.SCHEMA_NAME = ? AND tc.TABLE_NAME IN ($2, $3);",
    );
    assertEquals(values(q), ["S", "A", "B"]);
    assert(!q.sql.includes("information_schema"));
});

// The Trex SQL still passes through the HANA translator: it must come out of every
// SQL_TRANSLATOR mode with each parameter numbered once.
for (const mode of ["legacy", "shadow", "sqlrender-rs"]) {
    Deno.test(`Trex catalog SQL translates under SQL_TRANSLATOR=${mode}`, async () => {
        const previous = Deno.env.get("SQL_TRANSLATOR");
        const previousSink = setTranslatorLogSink(() => {});
        Deno.env.set("SQL_TRANSLATOR", mode);
        try {
            if (mode !== "legacy") await loadSqlRenderRs();
            for (const q of [
                schemaExistsQuery("trex", "DB", "S"),
                schemaTablesQuery("trex", "DB", "S"),
                tableColumnMetadataQuery("trex", "DB", "S", ["A", "B"]),
            ]) {
                const out = translateHanaToDuckdb(q.sql, "cdm", "vocab", "results", []);
                const used = [...out.matchAll(/\$(\d+)\b/g)].map((m) => Number(m[1]));
                assertEquals(
                    [...new Set(used)].sort((a, b) => a - b),
                    q.params.map((_, i) => i + 1),
                    out,
                );
                assert(!out.includes("?"), out);
            }
            await flushShadowWork();
        } finally {
            setTranslatorLogSink(previousSink);
            if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
            else Deno.env.set("SQL_TRANSLATOR", previous);
        }
    });
}
