import { deepStrictEqual, match, rejects } from "node:assert/strict";

Deno.env.set("SERVICE_ROUTES", JSON.stringify({ portalServer: "http://portal" }));
const { TrexDAO } = await import("./trex.dao.ts");

Deno.test("WebAPI binds concept lists once per distinct argument", async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const connection = {
    execute(sql: string, params: unknown[], done: (err: null, rows: unknown[]) => void) {
      calls.push({ sql, params });
      done(null, []);
    },
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
  });
  try {
    const dao = new TrexDAO("db", "cache", "cdm", "vocab", "results");
    const ids = [12345, 67890];
    await dao.getConceptsFromIdentifiers(ids);
    await dao.getExactConceptRecommended(ids);
    await dao.getMultipleExactConcepts(ids);
    await dao.getConceptRecordCount(ids, "results");
    await dao.getMappedConceptsLookup(ids);
    await dao.getAncestorsFromIdentifiers(ids, [42]);
    await dao.getConceptsFromIdentifiers([]);
    deepStrictEqual(calls.length, 7);
    for (const call of calls.slice(0, 5)) {
      match(call.sql, /ANY\(\$1\)/);
      deepStrictEqual(call.params, [{ value: ids }]);
    }
    deepStrictEqual(calls[4].sql.match(/ANY\(\$1\)/g)?.length, 3);
    match(calls[5].sql, /descendant_concept_id = ANY\(\$2\)/);
    deepStrictEqual(calls[5].params, [{ value: ids }, { value: [42] }]);
    deepStrictEqual(calls[6].params, [{ value: [] }]);
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});

Deno.test("HANA vocabulary queries use integer IN lists without Trex array parameters", async () => {
  const calls: string[] = [];
  const connection = {
    execute(sql: string, params: unknown[], done: (err: null, rows: unknown[]) => void) {
      deepStrictEqual(params, []);
      calls.push(sql);
      done(null, []);
    },
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
    tokioChannel: () => ({
      get: () => ({ data: {
        databaseCode: "demo", dialect: "hana", schemaName: "cdm",
        vocabSchemaName: "vocab", resultsSchemaName: "results",
      } }),
    }),
  });
  try {
    const dao = await TrexDAO.getTrexDao("test", "demo");
    const ids = [257012, 8507];
    await dao.getConceptsFromIdentifiers(ids);
    await dao.getExactConceptRecommended(ids);
    await dao.getMultipleExactConcepts(ids);
    await dao.getConceptRecordCount(ids, "results");
    await dao.getMappedConceptsLookup(ids);
    await dao.getAncestorsFromIdentifiers(ids, [42]);
    await dao.getConceptsFromIdentifiers([]);
    for (const sql of calls.slice(0, 6)) {
      match(sql, /IN \(257012, 8507\)/);
    }
    deepStrictEqual(calls[4].match(/IN \(257012, 8507\)/g)?.length, 3);
    match(calls[5], /descendant_concept_id IN \(42\)/);
    match(calls[6], /CONCEPT_ID IN \(NULL\)/);

    for (const id of [NaN, Infinity, 1.5, 2 ** 53, "1) OR 1=1 --"]) {
      await rejects(
        dao.getAncestorsFromIdentifiers(ids, [id as number]),
        /safe integer concept ID/,
      );
    }
    deepStrictEqual(calls.length, 7);
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});

Deno.test("WebAPI domain, vocabulary and related-concept queries alias columns to lowercase", async () => {
  const calls: string[] = [];
  const connection = {
    execute(sql: string, _params: unknown[], done: (err: null, rows: unknown[]) => void) {
      calls.push(sql);
      done(null, []);
    },
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
  });
  try {
    const dao = new TrexDAO("db", "cache", "cdm", "vocab", "results");
    await dao.getDomains();
    await dao.getVocabularies();
    await dao.getRelatedConceptsFromIdentifier(8507);
    for (const col of ["domain_id", "domain_name", "domain_concept_id"]) {
      match(calls[0], new RegExp(`\\b${col} as ${col}\\b`));
    }
    for (
      const col of [
        "vocabulary_id",
        "vocabulary_name",
        "vocabulary_reference",
        "vocabulary_version",
        "vocabulary_concept_id",
      ]
    ) {
      match(calls[1], new RegExp(`\\b${col} as ${col}\\b`));
    }
    for (
      const col of [
        "concept_id",
        "concept_name",
        "standard_concept",
        "invalid_reason",
        "concept_code",
        "concept_class_id",
        "domain_id",
        "vocabulary_id",
        "valid_start_date",
        "valid_end_date",
        "relationship_name",
        "relationship_distance",
      ]
    ) {
      match(calls[2], new RegExp(`\\bas ${col}\\b`));
    }
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});

Deno.test("HANA rows with uppercase keys reach lowercase readers", async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const connection = {
    execute(sql: string, params: unknown[], done: (err: null, rows: unknown[]) => void) {
      calls.push({ sql, params });
      done(null, [{ DOMAIN_ID: "Gender", CONCEPT_ID_2: 8507, ANCESTOR_ID: 1 }]);
    },
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
  });
  try {
    const dao = new TrexDAO("db", "cache", "cdm", "vocab", "results", "hana");
    const expected = [{ domain_id: "Gender", concept_id_2: 8507, ancestor_id: 1 }];
    deepStrictEqual(await dao.getDomains(), expected);
    deepStrictEqual(await dao.getVocabularies(), expected);
    deepStrictEqual(await dao.getMappedConceptsLookup([8507]), expected);
    deepStrictEqual(await dao.getMultipleExactConcepts([8507]), expected);
    deepStrictEqual(await dao.getExactConceptRecommended([8507]), expected);
    deepStrictEqual(await dao.getAncestorsFromIdentifiers([8507], [8507]), expected);
    deepStrictEqual(await dao.getRelatedConceptsFromIdentifier(8507), expected);

    const related = calls[calls.length - 1];
    deepStrictEqual(related.params, []);
    match(related.sql, /cr\.CONCEPT_ID_1 = 8507 /);
    deepStrictEqual(related.sql.includes("$1"), false);
    await rejects(
      dao.getRelatedConceptsFromIdentifier("1 OR 1=1" as unknown as number),
      /safe integer concept ID/,
    );
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});

Deno.test("DuckDB related-concept query binds the concept ID", async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const connection = {
    execute(sql: string, params: unknown[], done: (err: null, rows: unknown[]) => void) {
      calls.push({ sql, params });
      done(null, [{ concept_id: 8507 }]);
    },
  };
  const original = Reflect.get(globalThis, "Trex");
  Reflect.set(globalThis, "Trex", {
    databaseManager: () => ({ getConnection: () => connection }),
  });
  try {
    const dao = new TrexDAO("db", "cache", "cdm", "vocab", "results");
    deepStrictEqual(await dao.getRelatedConceptsFromIdentifier(8507), [{ concept_id: 8507 }]);
    match(calls[0].sql, /cr\.CONCEPT_ID_1 = \$1 /);
    deepStrictEqual(calls[0].params, [{ value: 8507 }]);
  } finally {
    Reflect.set(globalThis, "Trex", original);
  }
});
