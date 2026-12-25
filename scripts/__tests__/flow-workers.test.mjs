import { assertEquals } from "jsr:@std/assert";
import { flowWorkerEnabled } from "../flow-workers.ts";

const K = "D2E_STUDIES_WORKER";

Deno.test("a worker starts when nothing turns it off", () => {
  assertEquals(flowWorkerEnabled(true, K, {}, {}), true);
  assertEquals(flowWorkerEnabled(undefined, K, {}, {}), true);
});

Deno.test("--no-<name> turns a worker off whatever the env says", () => {
  assertEquals(flowWorkerEnabled(false, K, { [K]: "true" }, {}), false);
});

Deno.test("false in the environment or the env file turns a worker off", () => {
  assertEquals(flowWorkerEnabled(true, K, { [K]: "false" }, {}), false);
  assertEquals(flowWorkerEnabled(true, K, {}, { [K]: " FALSE " }), false);
});

Deno.test("the environment overrides the env file", () => {
  assertEquals(flowWorkerEnabled(true, K, { [K]: "true" }, { [K]: "false" }), true);
});

Deno.test("0, no and off turn a worker off too", () => {
  for (const v of ["0", "no", "Off"]) {
    assertEquals(flowWorkerEnabled(true, K, { [K]: v }, {}), false);
  }
});

Deno.test("any other value keeps a worker on", () => {
  for (const v of ["", "true", "1", "yes"]) {
    assertEquals(flowWorkerEnabled(true, K, { [K]: v }, {}), true);
  }
});
