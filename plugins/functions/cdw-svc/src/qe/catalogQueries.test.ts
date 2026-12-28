import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  columnDataTypeSubquery,
  columnNamesQuery,
  columnValuesQuery,
  patientViewColumnsSelect,
  relationCountQuery,
} from "./catalogQueries.ts";

const norm = (sql: string) => sql.replace(/\s+/g, " ").trim();
const placeholders = (sql: string) => sql.match(/\$\d+/g) ?? [];
const HANA_CATALOG_VIEWS = /\b(TABLE_COLUMNS|VIEW_COLUMNS)\b|from (tables|views) where/i;

Deno.test("columnNamesQuery on HANA reads TABLE_COLUMNS and VIEW_COLUMNS with 4 parameters", () => {
  const q = columnNamesQuery("hana", "ignored", "S", "T");
  assertEquals(
    norm(q.sql),
    'SELECT COLUMN_NAME FROM TABLE_COLUMNS WHERE SCHEMA_NAME = ? AND TABLE_NAME = ? UNION SELECT COLUMN_NAME FROM VIEW_COLUMNS WHERE SCHEMA_NAME = ? AND VIEW_NAME = ? ORDER BY "COLUMN_NAME"',
  );
  assertEquals(q.parameters.map((p) => p.value), ["S", "T", "S", "T"]);
});

Deno.test("columnNamesQuery on DuckDB reads information_schema and duckdb_columns with 6 parameters", () => {
  const q = columnNamesQuery("duckdb", "DB", "S", "T");
  assertEquals(
    norm(q.sql),
    'SELECT COLUMN_NAME AS "COLUMN_NAME" from information_schema.columns where table_catalog = $1::text AND table_schema = $2::text AND TABLE_NAME = $3::text UNION SELECT column_name as "COLUMN_NAME" from duckdb_columns() WHERE database_name = $4::text and schema_name = $5::text and table_name = $6::text ORDER BY "column_name"',
  );
  assertEquals(q.parameters.map((p) => p.value), ["DB", "S", "T", "DB", "S", "T"]);
  assertEquals(placeholders(q.sql).length, q.parameters.length);
  assert(!HANA_CATALOG_VIEWS.test(q.sql));
});

Deno.test("columnValuesQuery on HANA and DuckDB", () => {
  const hana = columnValuesQuery("hana", "ignored", "S", "T");
  assertEquals(
    norm(hana.sql),
    'SELECT COLUMN_NAME as "value" FROM VIEW_COLUMNS WHERE SCHEMA_NAME = %s AND VIEW_NAME = %s UNION SELECT COLUMN_NAME as "value" FROM TABLE_COLUMNS WHERE SCHEMA_NAME = %s AND TABLE_NAME = %s',
  );
  assertEquals(hana.parameters.map((p) => p.value), ["S", "T", "S", "T"]);

  const duck = columnValuesQuery("duckdb", "DB", "S", "T");
  assertEquals(
    norm(duck.sql),
    'SELECT column_name as "value" from information_schema.columns where table_catalog = %s AND table_schema = %s AND TABLE_NAME = %s UNION SELECT column_name as "value" from duckdb_columns() WHERE database_name = %s and schema_name = %s and table_name = %s ORDER BY "column_name"',
  );
  assertEquals(duck.parameters.map((p) => p.value), ["DB", "S", "T", "DB", "S", "T"]);
  assertEquals(duck.sql.match(/%s/g)?.length, duck.parameters.length);
  assert(!HANA_CATALOG_VIEWS.test(duck.sql));
});

Deno.test("relationCountQuery on HANA uses TABLES/VIEWS with 4 parameters and TABLECOUNT", () => {
  const q = relationCountQuery("hana", "ignored", "S", "T");
  assertEquals(
    norm(q.sql),
    "SELECT COUNT(*) AS tableCount from tables where schema_name=? and table_name=? UNION SELECT COUNT(*) AS tableCount from views where schema_name=? and view_name=?",
  );
  assertEquals(q.parameters.map((p) => p.value), ["S", "T", "S", "T"]);
  assertEquals(q.countColumn, "TABLECOUNT");
});

Deno.test("relationCountQuery on DuckDB carries its own catalog arguments and no longer relies on the translator", () => {
  const q = relationCountQuery("duckdb", "DB", "S", "T");
  assertEquals(
    norm(q.sql),
    "select count(*) AS tableCount from information_schema.tables where table_catalog=$1 and table_schema=$2 and table_name=$3 UNION select count(*) AS tableCount from duckdb_views where database_name=$4 and schema_name=$5 and view_name=$6",
  );
  assertEquals(q.parameters.map((p) => p.value), ["DB", "S", "T", "DB", "S", "T"]);
  // The 6 parameters and the 6 placeholders are produced together.
  assertEquals(placeholders(q.sql), ["$1", "$2", "$3", "$4", "$5", "$6"]);
  assertEquals(q.countColumn, "tableCount");
  assert(!HANA_CATALOG_VIEWS.test(q.sql));
});

Deno.test("relationCountQuery treats every non-HANA dialect as DuckDB", () => {
  for (const dialect of ["postgresql", "duckdb", undefined]) {
    assertEquals(relationCountQuery(dialect, "DB", "S", "T").parameters.length, 6);
  }
});

Deno.test("columnDataTypeSubquery on HANA", () => {
  assertEquals(
    norm(columnDataTypeSubquery("hana", "CODE", "VAL")),
    "Select DATA_TYPE_NAME as dataType from VIEW_COLUMNS WHERE VIEW_NAME = 'CODE' AND COLUMN_NAME = 'VAL' UNION Select DATA_TYPE_NAME as dataType from TABLE_COLUMNS WHERE TABLE_NAME = 'CODE' AND COLUMN_NAME = 'VAL'",
  );
});

Deno.test("columnDataTypeSubquery on DuckDB", () => {
  const sql = columnDataTypeSubquery("duckdb", "CODE", "VAL");
  assertEquals(
    norm(sql),
    `Select format_type(atttypid, atttypmod) as "dataType" from pg_attribute WHERE attrelid = (SELECT oid FROM pg_class WHERE relname = 'CODE') and attname = 'VAL' UNION Select data_type as "dataType" from information_schema.columns where table_schema='CODE' and column_name = 'VAL'`,
  );
  assert(!HANA_CATALOG_VIEWS.test(sql));
});

Deno.test("patientViewColumnsSelect on HANA and DuckDB", () => {
  assertEquals(
    norm(patientViewColumnsSelect("hana", "PAT")),
    "SELECT DISTINCT COLUMN_NAME AS BASIC_TYPE, 'PATIENT' AS origin, DATA_TYPE_NAME as DATATYPE FROM VIEW_COLUMNS WHERE VIEW_NAME='PAT'",
  );
  const duck = patientViewColumnsSelect("duckdb", "PAT");
  assertEquals(
    norm(duck),
    `select distinct attname as "BASIC_TYPE", 'PATIENT' AS origin, format_type(atttypid, atttypmod) as "DATATYPE" FROM pg_attribute where attrelid= (SELECT oid FROM pg_class WHERE relname = 'PAT')`,
  );
  assertStringIncludes(duck, "pg_attribute");
  assert(!HANA_CATALOG_VIEWS.test(duck));
});

Deno.test("every non-HANA dialect, postgresql included, gets the DuckDB SQL", () => {
  for (const [fn, args] of [
    [columnNamesQuery, ["DB", "S", "T"]],
    [columnValuesQuery, ["DB", "S", "T"]],
  ] as const) {
    assertEquals(fn("postgresql", ...args), fn("duckdb", ...args));
  }
  assertEquals(
    columnDataTypeSubquery("postgresql", "CODE", "VAL"),
    columnDataTypeSubquery("duckdb", "CODE", "VAL"),
  );
  assertEquals(
    patientViewColumnsSelect("postgresql", "PAT"),
    patientViewColumnsSelect("duckdb", "PAT"),
  );
});
