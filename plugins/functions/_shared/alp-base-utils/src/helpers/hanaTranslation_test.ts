import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { nativeSql, translateHanaToDuckdb, translateHanaToPostgres } from "./hanaTranslation.ts";
import { QueryObject } from "../QueryObject.ts";
import {
  getSqlTranslatorMode,
  flushShadowWork,
  loadSqlRenderRs,
  redactLiterals,
  setTranslatorLogSink,
  sqlRenderRsExecutes,
  sqlTranslationErrorDetails,
  SqlTranslationError,
  statementHashCount,
  toSqlRenderParamTypes,
  type TranslatorLogEvent,
} from "./sqlRenderRs.ts";

// A value that must never reach a log line.
const SECRET = "value-that-must-not-be-logged";

async function withTranslator(
  mode: string | undefined,
  body: (events: TranslatorLogEvent[]) => void | Promise<void>,
) {
  const previousMode = Deno.env.get("SQL_TRANSLATOR");
  const events: TranslatorLogEvent[] = [];
  const previousSink = setTranslatorLogSink((e) => events.push(e));
  if (mode === undefined) Deno.env.delete("SQL_TRANSLATOR");
  else Deno.env.set("SQL_TRANSLATOR", mode);
  try {
    if (mode !== "legacy") await loadSqlRenderRs();
    await body(events);
  } finally {
    setTranslatorLogSink(previousSink);
    if (previousMode === undefined) Deno.env.delete("SQL_TRANSLATOR");
    else Deno.env.set("SQL_TRANSLATOR", previousMode);
  }
}

const pg = (sql: string, params?: { value: string | number; type?: string }[]) =>
  translateHanaToPostgres(sql, "cdm", "vocab", "results", params);
const duck = (sql: string, params?: { value: string | number; type?: string }[]) =>
  translateHanaToDuckdb(sql, "cdm", "vocab", "results", params);

// ---- SQL_TRANSLATOR ---------------------------------------------------------------------------

Deno.test("SQL_TRANSLATOR defaults to sqlrender-rs and accepts legacy and shadow", async () => {
  await withTranslator(undefined, () => assertEquals(getSqlTranslatorMode(), "sqlrender-rs"));
  await withTranslator("", () => assertEquals(getSqlTranslatorMode(), "sqlrender-rs"));
  await withTranslator("legacy", () => assertEquals(getSqlTranslatorMode(), "legacy"));
  await withTranslator("shadow", () => assertEquals(getSqlTranslatorMode(), "shadow"));
  await withTranslator("sqlrender-rs", () => assertEquals(getSqlTranslatorMode(), "sqlrender-rs"));
  await withTranslator("SQLRENDER-RS", () => assertEquals(getSqlTranslatorMode(), "sqlrender-rs"));
});

Deno.test("only sqlrender-rs mode executes sqlrender-rs's translation", async () => {
  await withTranslator(undefined, () => assertEquals(sqlRenderRsExecutes(), true));
  await withTranslator("legacy", () => assertEquals(sqlRenderRsExecutes(), false));
  await withTranslator("shadow", () => assertEquals(sqlRenderRsExecutes(), false));
  await withTranslator("sqlrender-rs", () => assertEquals(sqlRenderRsExecutes(), true));
});

Deno.test("an unknown SQL_TRANSLATOR value falls back to legacy", () => {
  const previous = Deno.env.get("SQL_TRANSLATOR");
  Deno.env.set("SQL_TRANSLATOR", "sqlrender_rs");
  try {
    assertEquals(getSqlTranslatorMode(), "legacy");
  } finally {
    if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
    else Deno.env.set("SQL_TRANSLATOR", previous);
  }
});

// ---- legacy path (unchanged behaviour) --------------------------------------------------------

Deno.test("legacy: schema placeholders become quoted schema names", async () => {
  await withTranslator("legacy", (events) => {
    assertEquals(
      pg(`select * from $$SCHEMA$$."T" join $$VOCAB_SCHEMA$$.c on 1=1 join $$RESULT_SCHEMA$$.r on 1=1`),
      `select * from "cdm"."T" join "vocab".c on 1=1 join "results".r on 1=1`,
    );
    assertEquals(events, []);
  });
});

Deno.test("legacy: temp tables, sequences, casts and date functions", async () => {
  await withTranslator("legacy", () => {
    const both = (input: string, expected: string) => {
      assertEquals(pg(input), expected);
      assertEquals(duck(input), expected);
    };
    both(
      `CREATE LOCAL TEMPORARY COLUMN TABLE someuniquename AS (select * from existingPatientTable where 1=0)`,
      `CREATE TEMPORARY TABLE someuniquename AS (select * from existingPatientTable where 1=0)`,
    );
    both(`select schema."SEQUENCE".nextval;`, `select nextval('schema."SEQUENCE"');`);
    both(
      `SELECT TO_VARCHAR("COHORT_DEFINITION_DESCRIPTION") FROM schema."COHORT_DEFINITION"`,
      `SELECT ("COHORT_DEFINITION_DESCRIPTION")::varchar FROM schema."COHORT_DEFINITION"`,
    );
    both(`select YEAR(CURRENT_DATE);`, `select date_part('year', current_date);`);
    both(`select to_decimal(50);`, `select (50)::decimal;`);
    assertEquals(pg("   "), " ");
  });
});

Deno.test("legacy: DAYS_BETWEEN and LIKE_REGEXPR per dialect", async () => {
  await withTranslator("legacy", () => {
    const days = `TO_INTEGER(DAYS_BETWEEN ((("PATIENT"."DOB")),(("INTERACTION"."END"))) / 365)`;
    assertEquals(pg(days), `TO_INTEGER(("INTERACTION"."END"::date - "PATIENT"."DOB"::date) / 365)`);
    assertEquals(
      duck(days),
      `TO_INTEGER(date_diff ('day', (("PATIENT"."DOB")),(("INTERACTION"."END"))) / 365)`,
    );
    const regex = `(@REF."CONCEPT_CODE") LIKE_REGEXPR '@SEARCH_QUERY' FLAG 'i'`;
    assertEquals(pg(regex), `(@REF."CONCEPT_CODE") ~* '@SEARCH_QUERY' `);
    assertEquals(duck(regex), `(@REF."CONCEPT_CODE") ::VARCHAR ILIKE '@SEARCH_QUERY' `);
  });
});

Deno.test("legacy: duckdb casts time parameters to DATE and datetime parameters to TIMESTAMP", async () => {
  await withTranslator("legacy", () => {
    assertEquals(
      duck(`SELECT * FROM $$SCHEMA$$.person p WHERE p.a >= ? AND p.b = ? AND p.c = ?`, [
        { value: SECRET, type: "datetime" },
        { value: SECRET, type: "time" },
        { value: SECRET, type: "text" },
      ]),
      `SELECT * FROM "cdm".person p WHERE p.a >= CAST($1 AS TIMESTAMP) AND p.b = CAST($2 AS DATE) AND p.c = $3`,
    );
  });
});

// ---- parameter types --------------------------------------------------------------------------

Deno.test("D2E parameter types map to sqlrender-rs parameter types", () => {
  assertEquals(
    toSqlRenderParamTypes([
      { value: SECRET },
      { value: SECRET, type: "text" },
      { value: SECRET, type: "string" },
      { value: 1, type: "num" },
      { value: 1, type: "integer" },
      { value: SECRET, type: "time" },
      { value: SECRET, type: "datetime" },
      { value: SECRET, type: "buffer" },
    ]),
    ["text", "text", "text", "number", "number", "date", "timestamp", "binary"],
  );
  assertEquals(toSqlRenderParamTypes([{ value: SECRET, type: "time" }], "postgresql"), ["text"]);
  assertEquals(toSqlRenderParamTypes(undefined), []);
});

Deno.test("an unknown parameter type is an Unsupported construct", () => {
  const err = assertThrows(
    () => toSqlRenderParamTypes([{ value: SECRET, type: "blob" }]),
    SqlTranslationError,
  );
  assertEquals(err.kind, "Unsupported");
  assertEquals(err.construct, "blob parameter");
  assert(!err.message.includes(SECRET));
});

// ---- SQL_TRANSLATOR=sqlrender-rs --------------------------------------------------------------

const PARAM_SQL = `SELECT P0."person_id" FROM $$SCHEMA$$."person" P0 ` +
  `WHERE P0."birth_datetime" >= ? AND P0."gender" = ?`;

Deno.test("sqlrender-rs: placeholders, dollar parameters and %t casts", async () => {
  await withTranslator("sqlrender-rs", (events) => {
    const sql = `SELECT P0."person_id" FROM $$SCHEMA$$."person" P0 JOIN $$VOCAB_SCHEMA$$."concept" C ` +
      `ON C."concept_id" = P0."gender_concept_id" WHERE P0."birth_datetime" >= ? AND C."concept_name" = ? ` +
      `AND P0."year_of_birth" > ?`;
    const params = [
      { value: SECRET, type: "time" },
      { value: SECRET, type: "text" },
      { value: 1, type: "integer" },
    ];
    assert(/CAST\(\$1 AS DATE\)/i.test(duck(sql, params)));
    assert(!/CAST\(\$1 AS/i.test(pg(sql, params)));
    for (const out of [duck(sql, params), pg(sql, params)]) {
      assert(!out.includes("$$"), out);
      assert(!out.includes("?"), out);
      assert(/cdm/.test(out) && /vocab/.test(out), out);
      assert(out.includes("$2") && out.includes("$3"), out);
    }
    assertEquals(events, []);
  });
});

Deno.test("sqlrender-rs: a datetime parameter is cast to TIMESTAMP", async () => {
  await withTranslator("sqlrender-rs", () => {
    const out = duck(`SELECT 1 AS "x" FROM $$SCHEMA$$."person" P0 WHERE P0."birth_datetime" >= ?`, [
      { value: SECRET, type: "datetime" },
    ]);
    assert(/CAST\(\$1 AS TIMESTAMP\)/i.test(out), out);
  });
});

Deno.test("sqlrender-rs: an untranslatable statement throws SqlTranslationError naming the construct", async () => {
  await withTranslator("sqlrender-rs", (events) => {
    const sql = `SELECT "concept_name" FROM $$VOCAB_SCHEMA$$."concept" WHERE "concept_name" LIKE_REGEXPR ? FLAG 'i'`;
    const err = assertThrows(() => duck(sql, [{ value: SECRET, type: "text" }]), SqlTranslationError);
    assertEquals(err.kind, "Unsupported");
    assert(err.construct, "construct is named");
    assert(err.message.includes(err.construct!), err.message);
    assertEquals(events.length, 1);
    assertEquals(events[0].event, "sql_translator_error");
    assertEquals(events[0].construct, err.construct);
    assertEquals(events[0].paramTypes, ["text"]);
    assert(!JSON.stringify(events).includes(SECRET));
  });
});

Deno.test("sqlrender-rs: buffer and untyped byte parameters are binary, never cast", async () => {
  await withTranslator("sqlrender-rs", (events) => {
    const sql = `UPDATE $$SCHEMA$$."t" SET "b" = ?, "c" = ? WHERE "id" = ?`;
    const out = pg(sql, [
      { value: SECRET, type: "buffer" },
      { value: new TextEncoder().encode(SECRET) } as never,
      { value: SECRET, type: "text" },
    ]);
    assertEquals(out.replace(/\s+/g, " "), `UPDATE "cdm"."t" SET "b" = $1, "c" = $2 WHERE "id" = $3`);
    assertEquals(events, []);
  });
});

// ---- SQL_TRANSLATOR=shadow --------------------------------------------------------------------

Deno.test("shadow: returns the legacy result and logs both translations", async () => {
  const params = [{ value: SECRET, type: "time" }, { value: SECRET, type: "text" }];
  let legacy = "";
  await withTranslator("legacy", () => {
    legacy = duck(PARAM_SQL, params);
  });
  await withTranslator("shadow", async (events) => {
    assertEquals(duck(PARAM_SQL, params), legacy);
    assertEquals(events, [], "the comparison runs after the legacy result is returned");
    await flushShadowWork();
    assertEquals(events.length, 1);
    const [e] = events;
    assertEquals(e.event, "sql_translator_shadow");
    assertEquals(e.target, "duckdb");
    assertEquals(e.statement, PARAM_SQL);
    assertEquals(e.paramTypes, ["time", "text"]);
    assertEquals(e.outcome, "different");
    assertEquals(e.legacy, legacy);
    assert(e.sqlrenderRs && !e.sqlrenderRs.includes("$$"));
    assert(!JSON.stringify(events).includes(SECRET));
  });
});

Deno.test("shadow: an equal translation is logged as same, without the texts", async () => {
  await withTranslator("shadow", async (events) => {
    const sql = `SELECT "a" FROM "t"`;
    assertEquals(pg(sql), sql);
    await flushShadowWork();
    assertEquals(events.length, 1);
    assertEquals(events[0].outcome, "same");
    assertEquals(events[0].legacy, undefined);
  });
});

Deno.test("shadow: a sqlrender-rs error is logged by construct and the legacy result is used", async () => {
  const sql = `SELECT "concept_name" FROM $$VOCAB_SCHEMA$$."concept" WHERE "concept_name" LIKE_REGEXPR ? FLAG 'i'`;
  const params = [{ value: SECRET, type: "text" }];
  let legacy = "";
  await withTranslator("legacy", () => {
    legacy = pg(sql, params);
  });
  await withTranslator("shadow", async (events) => {
    assertEquals(pg(sql, params), legacy);
    await flushShadowWork();
    assertEquals(events.length, 1);
    assertEquals(events[0].outcome, "error");
    assertEquals(events[0].kind, "Unsupported");
    assert(events[0].construct);
    assert(!JSON.stringify(events).includes(SECRET));
  });
});

Deno.test("shadow: a buffer parameter is translated as binary", async () => {
  await withTranslator("shadow", async (events) => {
    const sql = `SELECT 1 AS "x" FROM $$SCHEMA$$."t" WHERE "b" = ?`;
    assertEquals(duck(sql, [{ value: SECRET, type: "buffer" }]), `SELECT 1 AS "x" FROM "cdm"."t" WHERE "b" = $1`);
    await flushShadowWork();
    assertEquals(events[0].outcome, "same");
    assertEquals(events[0].paramTypes, ["buffer"]);
  });
});

Deno.test("sqlrender-rs: a config write keeps the time of day of its %t parameters", async () => {
  await withTranslator("sqlrender-rs", () => {
    const sql = `UPDATE "ConfigDbModels_Config" SET "Modified" = ? WHERE "Id" = ?`;
    const params = [{ value: SECRET, type: "time" }, { value: SECRET, type: "text" }];
    // Uncast, as legacy: the LONGDATE column's timestamp type decides.
    assertEquals(pg(sql, params), `UPDATE "ConfigDbModels_Config" SET "Modified" = $1 WHERE "Id" = $2`);
  });
});

// query-gen sends %t for a date or an ISO timestamp compared with a date attribute.
const QUERY_GEN_T = `SELECT "person_id" FROM $$SCHEMA$$."observation_period" ` +
  `WHERE "observation_period_start_date" >= ?`;

for (const mode of ["legacy", "sqlrender-rs"]) {
  Deno.test(`${mode}: query-gen %t on duckdb is a DATE cast`, async () => {
    await withTranslator(mode === "legacy" ? undefined : mode, () => {
      const out = duck(QUERY_GEN_T, [{ value: "2025-05-20T09:36:04.000Z", type: "time" }]);
      assert(/"observation_period_start_date"\s*>=\s*CAST\(\$1 AS DATE\)/i.test(out), out);
    });
  });
}

Deno.test("shadow: redaction and hashing run after the legacy result is returned", async () => {
  await withTranslator("shadow", async (events) => {
    const before = statementHashCount();
    duck(`SELECT "a" FROM $$SCHEMA$$."t" WHERE "b" = '${SECRET}'`);
    assertEquals(statementHashCount(), before);
    assertEquals(events, []);
    await flushShadowWork();
    assertEquals(statementHashCount(), before + 1);
    assertEquals(events.length, 1);
  });
});

// ---- engine-native statements ----------------------------------------------------------------

// The DuckDB statements analytics-svc sends through the translating connection (DBDAO's cache
// clear, the HTTP-test null order). They are not HANA and sqlrender-rs rejects some of them.
const NATIVE = [
  "CALL postgres_clear_cache();",
  "CALL bigquery_clear_cache();",
  "SET default_null_order = 'NULLS_FIRST'",
];

for (const mode of ["legacy", "shadow", "sqlrender-rs"]) {
  Deno.test(`${mode}: a nativeSql statement passes through unchanged and logs nothing`, async () => {
    await withTranslator(mode, async (events) => {
      for (const sql of NATIVE) {
        assertEquals(duck(nativeSql(sql)), sql);
        assertEquals(pg(nativeSql(sql)), sql);
      }
      await flushShadowWork();
      assertEquals(events, []);
    });
  });
}

Deno.test("sqlrender-rs: the same text without nativeSql is still translated", async () => {
  await withTranslator("sqlrender-rs", (events) => {
    const sql = "SET default_null_order = 'NULLS_LAST'";
    assertThrows(() => duck(sql), SqlTranslationError);
    assertEquals(events.length, 1);
  });
});

Deno.test("sqlrender-rs: QueryObject keeps a nativeSql statement native up to the connection", async () => {
  await withTranslator("sqlrender-rs", async (events) => {
    const sql = "SET default_null_order = 'NULLS_FIRST'";
    const executed: string[] = [];
    const connection = {
      schemaName: "cdm",
      executeQuery: (q: string, params: never[], cb: (err: unknown, r: unknown) => void) => {
        executed.push(duck(q, params));
        cb(null, []);
      },
      getTranslatedSql: (q: string) => duck(q),
    };
    await QueryObject.format(nativeSql(sql)).executeQuery(connection as never);
    assertEquals(executed, [sql]);
    assertEquals(events, []);
  });
});

// ---- what logs and errors may carry -----------------------------------------------------------

Deno.test("string literals are redacted, identifiers and escapes kept", () => {
  assertEquals(
    redactLiterals(`SELECT "it's" FROM t WHERE a = 'O''Brien' AND b LIKE_REGEXPR 'x' FLAG 'i'`),
    `SELECT "it's" FROM t WHERE a = '?' AND b LIKE_REGEXPR '?' FLAG '?'`,
  );
  assertEquals(redactLiterals(`a = 'unterminated`), `a = '?'`);
  assertEquals(redactLiterals(`"a""b" = ''`), `"a""b" = '?'`);
});

Deno.test("numeric literals are redacted, names and parameter markers kept", () => {
  assertEquals(
    redactLiterals(`SELECT "c1", t2.x FROM t2 WHERE "age" >= 42 AND v < 3.5 AND w = .25 AND z > 1e-3 AND p = $1 AND q = ?`),
    `SELECT "c1", t2.x FROM t2 WHERE "age" >= ? AND v < ? AND w = ? AND z > ? AND p = $1 AND q = ?`,
  );
  assertEquals(redactLiterals(`a IN (7,8) AND b=-9`), `a IN (?,?) AND b=-?`);
});

// DomainValuesSvc inlines the user's search text into LIKE_REGEXPR as a literal. The POSIX
// class keeps the pattern outside what sqlrender-rs maps, so the statement fails.
const INLINED = `SELECT "concept_name" FROM $$VOCAB_SCHEMA$$."concept" ` +
  `WHERE "concept_name" LIKE_REGEXPR '[[:alpha:]]${SECRET}' FLAG 'i'`;

Deno.test("sqlrender-rs: an inlined literal reaches neither the log nor the error", async () => {
  await withTranslator("sqlrender-rs", (events) => {
    const err = assertThrows(() => duck(INLINED), SqlTranslationError);
    assert(!err.message.includes(SECRET), err.message);
    assertEquals(events.length, 1);
    assertEquals(events[0].statementHash.length, 12);
    // The hash is of the redacted text: the same statement with another literal hashes the same.
    assertThrows(() => duck(INLINED.replace(SECRET, "other")), SqlTranslationError);
    assertEquals(events[1].statementHash, events[0].statementHash);
    assert(events[0].statement.includes("LIKE_REGEXPR '?'"), events[0].statement);
    assert(!JSON.stringify(events).includes(SECRET));
  });
});

Deno.test("shadow: an inlined literal reaches no log event", async () => {
  await withTranslator("shadow", async (events) => {
    duck(INLINED);
    pg(`SELECT "a" FROM "t" WHERE "b" = '${SECRET}' AND "c" = ?`, [{ value: SECRET, type: "datetime" }]);
    await flushShadowWork();
    assertEquals(events.length, 2);
    assertEquals(events[0].outcome, "error");
    assertEquals(events[1].outcome, "different");
    assert(events[1].legacy && events[1].sqlrenderRs);
    assert(!JSON.stringify(events).includes(SECRET));
  });
});

Deno.test("kind and construct survive an error rebuilt from its message", async () => {
  await withTranslator("sqlrender-rs", () => {
    const err = assertThrows(() => duck(INLINED), SqlTranslationError);
    const rebuilt = new Error(err.message);
    assertEquals(sqlTranslationErrorDetails(rebuilt), { kind: err.kind, construct: err.construct });
    assertEquals(sqlTranslationErrorDetails(err), { kind: err.kind, construct: err.construct });
    assertEquals(sqlTranslationErrorDetails(new Error("connection reset")), null);
    const noConstruct = new SqlTranslationError("NotLoaded", undefined, "duckdb", "x");
    assertEquals(sqlTranslationErrorDetails(new Error(noConstruct.message)), { kind: "NotLoaded" });
  });
});
