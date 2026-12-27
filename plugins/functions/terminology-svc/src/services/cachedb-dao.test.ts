import { deepStrictEqual, match } from "node:assert/strict";
import { CachedbDAO } from "./cachedb-dao.ts";

Deno.test("terminology binds numeric and string lists separately from scalar filters", async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const connection = {
    execute(sql: string, params: unknown[], done: (err: null, rows: unknown[]) => void) {
      calls.push({ sql, params });
      done(null, []);
    },
    close() {},
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
  });
  try {
    const dao = new CachedbDAO("vocab", 0, "db", "cdm", "results");
    const ids = [12345, 67890];
    const names = ["Maps to", "O'Brien"];
    await dao.getExactConceptRecommended(ids);
    await dao.getExactConceptDescendants(ids);
    await dao.getConceptRelationship(ids, "Maps to");
    await dao.getRelationships(names);
    deepStrictEqual(calls.map((c) => c.params), [
      [{ value: ids }],
      [{ value: ids }],
      [{ value: ids }, { value: "Maps to" }],
      [{ value: names }],
    ]);
    for (const call of calls) match(call.sql, /ANY\(\$1\)/);
    match(calls[2].sql, /relationship_id = \$2/);
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});

for (const [concept, synonym] of [[false, false], [true, false], [true, true]]) {
  Deno.test(`concept search only uses FTS indexes present in the cache (concept=${concept}, synonym=${synonym})`, async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const connection = {
      execute(sql: string, params: unknown[], done: (err: null, rows: unknown[]) => void) {
        calls.push({ sql, params });
        done(null, sql.includes("duckdb_functions()") ? [{ concept, synonym }] : [{ count: "0" }]);
      },
      close() {},
    };
    const original = Reflect.get(globalThis, "Trex");
    Reflect.set(globalThis, "Trex", {
      databaseManager: () => ({ getConnection: () => connection }),
    });
    try {
      const dao = new CachedbDAO("vocab", 0, "db", "cdm", "results");
      const filters = { conceptClassId: [], domainId: [], standardConcept: [], vocabularyId: [], validity: [] };
      await dao.getConceptsCount("diabetes", filters);
      deepStrictEqual(calls[0].params, [
        { value: "fts_vocab_concept" },
        { value: "fts_vocab_concept_synonym" },
        { value: "vocab" },
      ]);
      const sql = calls[1].sql;
      deepStrictEqual(sql.includes("fts_vocab_concept.match_bm25"), concept);
      deepStrictEqual(sql.includes("fts_vocab_concept_synonym.match_bm25"), synonym);
      deepStrictEqual(sql.includes("fts_document_identifier_id"), synonym);
    } finally {
      Reflect.set(globalThis, "Trex", original);
    }
  });
}

Deno.test("concept search skips the FTS probe for identifier and empty queries", async () => {
  const calls: string[] = [];
  const connection = {
    execute(sql: string, _params: unknown[], done: (err: null, rows: unknown[]) => void) {
      calls.push(sql);
      done(null, [{ count: "0" }]);
    },
    close() {},
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
  });
  try {
    const dao = new CachedbDAO("vocab", 0, "db", "cdm", "results");
    const filters = { conceptClassId: [], domainId: [], standardConcept: [], vocabularyId: [], validity: [] };
    await dao.getConceptsCount("", filters);
    await dao.getConceptsCount("201826", filters);
    deepStrictEqual(calls.length, 2);
    deepStrictEqual(calls.some((sql) => sql.includes("duckdb_functions()")), false);
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});
