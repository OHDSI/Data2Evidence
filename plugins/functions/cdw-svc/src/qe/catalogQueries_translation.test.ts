// The DuckDB/PostgreSQL catalog SQL still passes through the HANA translator, so it must come
// out of every SQL_TRANSLATOR mode with each parameter numbered once.
import { assertEquals } from "jsr:@std/assert@1";
import {
  translateHanaToDuckdb,
  translateHanaToPostgres,
} from "../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
import {
  flushShadowWork,
  loadSqlRenderRs,
  setTranslatorLogSink,
} from "../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";
import { upsertUserDefaultConfigQuery } from "../../../_shared/alp-config-utils/src/utils/userDefaultConfigQuery.ts";
import {
  columnDataTypeSubquery,
  columnNamesQuery,
  columnValuesQuery,
  patientViewColumnsSelect,
  relationCountQuery,
} from "./catalogQueries.ts";

// QueryObject.format writes each %s as `?`.
const formatted = (sql: string) => sql.replace(/%s/g, "?");

const statements: Record<string, { sql: string; parameters: number }> = {
  columnNames: { sql: columnNamesQuery("duckdb", "DB", "S", "T").sql, parameters: 6 },
  columnValues: { sql: formatted(columnValuesQuery("duckdb", "DB", "S", "T").sql), parameters: 6 },
  relationCount: { sql: relationCountQuery("duckdb", "DB", "S", "T").sql, parameters: 6 },
  columnDataType: {
    sql: `SELECT * FROM (${columnDataTypeSubquery("duckdb", "CODE", "VAL")}) dataType`,
    parameters: 0,
  },
  patientViewColumns: { sql: patientViewColumnsSelect("duckdb", "PAT"), parameters: 0 },
  upsertUserDefaultConfig: { sql: formatted(upsertUserDefaultConfigQuery("duckdb")), parameters: 4 },
};

for (const mode of ["legacy", "shadow", "sqlrender-rs"]) {
  Deno.test(`catalog SQL translates under SQL_TRANSLATOR=${mode}`, async () => {
    const previous = Deno.env.get("SQL_TRANSLATOR");
    const previousSink = setTranslatorLogSink(() => {});
    Deno.env.set("SQL_TRANSLATOR", mode);
    try {
      if (mode !== "legacy") await loadSqlRenderRs();
      for (const [name, { sql, parameters }] of Object.entries(statements)) {
        for (const translate of [translateHanaToDuckdb, translateHanaToPostgres]) {
          const out = translate(sql, "cdm", "vocab", "results", []);
          const used = [...out.matchAll(/\$(\d+)\b/g)].map((m) => Number(m[1]));
          assertEquals(
            [...new Set(used)].sort((a, b) => a - b),
            Array.from({ length: parameters }, (_, i) => i + 1),
            `${name}: ${out}`,
          );
          assertEquals(out.includes("?"), false, `${name}: ${out}`);
        }
      }
      await flushShadowWork();
    } finally {
      setTranslatorLogSink(previousSink);
      if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
      else Deno.env.set("SQL_TRANSLATOR", previous);
    }
  });
}
