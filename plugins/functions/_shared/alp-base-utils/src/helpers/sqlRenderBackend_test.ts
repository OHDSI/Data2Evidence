import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { selectSqlRender } from "./sqlRenderBackend.ts";

const wasm = { translateFrom: () => "WASM" };
const loadWasm = () => Promise.resolve(wasm);
const native = { translateFrom: () => "native", version: () => "test-revision" };
const trex = { databaseManager: () => ({ sqlrender: native }) };

Deno.test("auto prefers Trex without loading WASM and preserves the synchronous API", async () => {
  const result = await selectSqlRender("auto", trex, () => {
    throw new Error("unexpected WASM load");
  });
  assertEquals(result.backend, "native");
  assertEquals(result.revision, "test-revision");
  assertEquals(result.translator.translateFrom("SELECT 1", "hana", "duckdb"), "native");
});

Deno.test("old images and standalone Deno retain the WASM path until cutover", async () => {
  for (const runtime of [undefined, { databaseManager: () => ({}) }]) {
    assertEquals((await selectSqlRender("auto", runtime, loadWasm)).backend, "wasm");
    await assertRejects(() => selectSqlRender("native", runtime, loadWasm), Error, "unavailable");
  }
  assertEquals((await selectSqlRender("wasm", trex, loadWasm)).backend, "wasm");
  await assertRejects(() => selectSqlRender("other", trex, loadWasm), Error, "SQLRENDER_BACKEND");
});

Deno.test("native failures never retry through WASM", async () => {
  const broken = {
    ...native,
    version: () => {
      throw new Error("missing extension");
    },
  };
  await assertRejects(
    () => selectSqlRender("auto", { databaseManager: () => ({ sqlrender: broken }) }, loadWasm),
    Error,
    "missing extension",
  );
  const failure = Object.assign(new Error("unsupported"), { kind: "Unsupported", construct: "regex" });
  const translator = {
    ...native,
    translateFrom: () => {
      throw failure;
    },
  };
  const result = await selectSqlRender("native", {
    databaseManager: () => ({ sqlrender: translator }),
  }, loadWasm);
  assertEquals(assertThrows(() => result.translator.translateFrom("x", "hana", "duckdb")), failure);
});
