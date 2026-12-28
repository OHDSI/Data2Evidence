// Run with the Trex sqlrender extension's tests/preload.ts. Compare translated
// text exactly, without logging SQL or parameters on a mismatch.
import { selectSqlRender } from "../../plugins/functions/_shared/alp-base-utils/src/helpers/sqlRenderBackend.ts";
import { toSqlRenderParamTypes } from "../../plugins/functions/_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";
import * as wasm from "../../plugins/functions/_shared/sqlrender-rs/index.js";

const { translator: native, revision } = await selectSqlRender(
  "native",
  Reflect.get(globalThis, "Trex"),
  () => Promise.resolve(wasm),
);
const path = new URL(
  "../../plugins/functions/_shared/alp-base-utils/src/helpers/testdata/hana-corpus-subset.jsonl",
  import.meta.url,
);
const rows = (await Deno.readTextFile(path)).trim().split("\n").map((line) => JSON.parse(line));
const timings = { native: 0, wasm: 0 };
let count = 0;
for (const { id, sql, params } of rows) {
  for (const target of ["duckdb", "postgresql"] as const) {
    const options = {
      schemaPlaceholders: { SCHEMA: "cdm", VOCAB_SCHEMA: "vocab", RESULT_SCHEMA: "results" },
      paramStyle: "dollar" as const,
      paramTypes: toSqlRenderParamTypes(params.map((type: string) => ({ type })), target),
    };
    const start = performance.now();
    const expected = wasm.translateFrom(sql, "hana", target, options);
    const middle = performance.now();
    const actual = native.translateFrom(sql, "hana", target, options);
    timings.wasm += middle - start;
    timings.native += performance.now() - middle;
    if (actual !== expected) throw new Error(`Translation mismatch for ${id} on ${target}`);
    count++;
  }
}
if (!count) throw new Error("Empty translation corpus");
console.log({ revision, identical: count, milliseconds: timings });
