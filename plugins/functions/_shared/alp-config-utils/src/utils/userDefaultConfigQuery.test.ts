import { assertEquals } from "jsr:@std/assert@1";
import { upsertUserDefaultConfigQuery } from "./userDefaultConfigQuery.ts";

const norm = (sql: string) => sql.replace(/\s+/g, " ").trim();

Deno.test("upsertUserDefaultConfigQuery on HANA keeps the UPSERT", () => {
  assertEquals(
    upsertUserDefaultConfigQuery("hana"),
    'UPSERT "ConfigDbModels_UserDefaultConfig" ("User", "ConfigType", "ConfigId", "ConfigVersion") VALUES (%s,%s,%s,%s) WITH PRIMARY KEY',
  );
});

Deno.test("upsertUserDefaultConfigQuery on DuckDB and PostgreSQL uses ON CONFLICT", () => {
  for (const dialect of ["duckdb", "postgresql", undefined]) {
    assertEquals(
      norm(upsertUserDefaultConfigQuery(dialect)),
      'INSERT INTO "ConfigDbModels_UserDefaultConfig" ("User", "ConfigType", "ConfigId", "ConfigVersion") VALUES (%s,%s,%s,%s) on conflict ("User", "ConfigType") do update set "User" = $1, "ConfigType" = $2, "ConfigId" = $3, "ConfigVersion" = $4',
    );
  }
});
