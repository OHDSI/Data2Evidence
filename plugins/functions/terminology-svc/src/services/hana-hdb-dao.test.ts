import { deepStrictEqual } from "node:assert/strict";
import { env } from "../env.ts";
import { HanaHDBDao } from "./hana-hdb-dao.ts";

const filters = { conceptClassId: [], domainId: [], standardConcept: [], vocabularyId: [], validity: [] };

async function runCountSearch(vocabSchema: string, synonymType: string, searchText: string) {
  Object.assign(env, { HANA_FTS_FUZZY: 0.8 });
  const calls: { sql: string; params: unknown[] }[] = [];
  const client = {
    prepare(sql: string, cb: (err: null, stmt: unknown) => void) {
      cb(null, {
        exec(params: unknown[], done: (err: null, rows: unknown[]) => void) {
          calls.push({ sql, params });
          done(null, sql.includes("SYS.TABLE_COLUMNS") ? [{ DATA_TYPE_NAME: synonymType }] : [{ COUNT: "0" }]);
        },
      });
    },
    end() {},
  };
  const dao = new HanaHDBDao("jwt", vocabSchema, "db");
  Reflect.set(dao, "getHanaHDBConnection", () => client);
  await dao.getConceptsCount(searchText, filters);
  await dao.getConceptsCount(searchText, filters);
  return calls;
}

const synonymContains = (sql: string) =>
  sql.split("\n").find((line) => line.includes("CONTAINS (concept_synonym_name"))!;

Deno.test("HANA synonym search uses substring fuzzy mode for string columns", async () => {
  const calls = await runCountSearch("VOCAB_NVARCHAR", "NVARCHAR", "diabetes");
  deepStrictEqual(calls.filter((c) => c.sql.includes("SYS.TABLE_COLUMNS")).length, 1);
  deepStrictEqual(synonymContains(calls[1].sql).includes("substringsearch"), true);
});

Deno.test("HANA synonym search drops substring fuzzy mode for NCLOB columns", async () => {
  const calls = await runCountSearch("VOCAB_NCLOB", "NCLOB", "diabetes");
  deepStrictEqual(synonymContains(calls[1].sql).includes("substringsearch"), false);
  deepStrictEqual(
    calls[1].sql.includes("CONTAINS (*, (?), FUZZY(0.8, 'similarCalculationMode=substringsearch'))"),
    true,
  );
});

Deno.test("HANA search scores exact concept_code and concept_name matches highest", async () => {
  const calls = await runCountSearch("VOCAB_EXACT", "NVARCHAR", " E11 ");
  const search = calls[1];
  deepStrictEqual(search.sql.includes("select concept_id, 1 as match_score"), true);
  deepStrictEqual(search.sql.includes("UPPER(concept_code) = UPPER(?) OR LOWER(concept_name) = LOWER(?)"), true);
  deepStrictEqual(search.params, ['" E11 "', '" E11 "', "E11", "E11"]);
  deepStrictEqual(search.sql.split("?").length - 1, search.params.length);
});
