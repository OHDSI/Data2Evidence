// The statements of the sqlrender-rs HANA corpus (fixtures/hana/corpus.jsonl, captured from D2E
// query generation) that the vendored build translates to both DuckDB and PostgreSQL. The others
// still stop at an Unsupported construct; they join this subset as sqlrender-rs maps them.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { translateHanaToDuckdb, translateHanaToPostgres } from "./hanaTranslation.ts";
import {
  flushShadowWork,
  loadSqlRenderRs,
  setTranslatorLogSink,
  type TranslatorLogEvent,
} from "./sqlRenderRs.ts";

interface CorpusRow {
  id: string;
  sql: string;
  params: string[];
}

const corpus: CorpusRow[] = (
  await Deno.readTextFile(new URL("./testdata/hana-corpus-subset.jsonl", import.meta.url))
)
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line));

const VALUE = "corpus-parameter-value";
const parametersOf = (row: CorpusRow) =>
  row.params.map((type) => ({ value: type === "integer" ? 7 : VALUE, type }));

const translators = {
  duckdb: (row: CorpusRow) =>
    translateHanaToDuckdb(row.sql, "cdm", "vocab", "results", parametersOf(row)),
  postgresql: (row: CorpusRow) =>
    translateHanaToPostgres(row.sql, "cdm", "vocab", "results", parametersOf(row)),
};

async function inMode(
  mode: string | undefined,
  body: (events: TranslatorLogEvent[]) => void | Promise<void>,
) {
  const previous = Deno.env.get("SQL_TRANSLATOR");
  const events: TranslatorLogEvent[] = [];
  const previousSink = setTranslatorLogSink((e) => events.push(e));
  if (mode === undefined) Deno.env.delete("SQL_TRANSLATOR");
  else Deno.env.set("SQL_TRANSLATOR", mode);
  try {
    if (mode !== "legacy") await loadSqlRenderRs();
    await body(events);
  } finally {
    setTranslatorLogSink(previousSink);
    if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
    else Deno.env.set("SQL_TRANSLATOR", previous);
  }
}

Deno.test("corpus subset: well formed", () => {
  assertEquals(corpus.length, 154);
  assertEquals(new Set(corpus.map((r) => r.id)).size, corpus.length);
});

Deno.test("corpus subset: sqlrender-rs translates every statement for duckdb and postgresql", async () => {
  await inMode("sqlrender-rs", (events) => {
    for (const row of corpus) {
      for (const [target, translate] of Object.entries(translators)) {
        const label = `${row.id} ${target}`;
        const out = translate(row);
        assert(!out.includes("$$"), `${label}: placeholder left`);
        const used = new Set([...out.matchAll(/\$(\d+)\b/g)].map((m) => Number(m[1])));
        assertEquals(
          [...used].sort((a, b) => a - b),
          row.params.map((_, i) => i + 1),
          `${label}: parameters`,
        );
        for (const [placeholder, schema] of [
          ["$$SCHEMA$$", "cdm"],
          ["$$VOCAB_SCHEMA$$", "vocab"],
          ["$$RESULT_SCHEMA$$", "results"],
        ]) {
          if (row.sql.includes(placeholder)) assert(out.includes(schema), `${label}: ${schema}`);
        }
      }
    }
    assertEquals(events, []);
  });
});

Deno.test("corpus subset: shadow returns the legacy translation and logs no error", async () => {
  const legacy = new Map<string, string>();
  await inMode("legacy", () => {
    for (const row of corpus) {
      for (const [target, translate] of Object.entries(translators)) {
        legacy.set(`${row.id} ${target}`, translate(row));
      }
    }
  });
  await inMode("shadow", async (events) => {
    for (const row of corpus) {
      for (const [target, translate] of Object.entries(translators)) {
        assertEquals(translate(row), legacy.get(`${row.id} ${target}`));
      }
    }
    await flushShadowWork();
    assertEquals(events.length, corpus.length * 2);
    assertEquals(events.filter((e) => e.outcome === "error"), []);
    assert(!JSON.stringify(events).includes(VALUE));
  });
});
