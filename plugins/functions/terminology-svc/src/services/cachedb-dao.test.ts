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
