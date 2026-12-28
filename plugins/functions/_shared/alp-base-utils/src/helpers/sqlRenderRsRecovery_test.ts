import { assertEquals } from "jsr:@std/assert@1";
import * as sqlRender from "../../../sqlrender-rs/index.js";

// Concurrent requests that hit a failed instance each call reinitialize(); they await the same
// spare, and the translator must work afterwards.
Deno.test("concurrent reinitialize after a trap leaves a working instance", async () => {
  try {
    sqlRender.panicForTests();
  } catch (_) {
    // expected: the module traps
  }
  assertEquals(sqlRender.isPoisonedForTests(), true);
  await Promise.all([sqlRender.reinitialize(), sqlRender.reinitialize(), sqlRender.reinitialize()]);
  assertEquals(sqlRender.isPoisonedForTests(), false);
  const sql = sqlRender.translateFrom(`SELECT "a" FROM "t"`, "hana", "duckdb", {});
  assertEquals(typeof sql, "string");
});
