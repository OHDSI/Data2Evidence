// Loads the WebAssembly module (Deno or Node) and wraps the raw exports: failures are thrown as
// SqlRenderError, and an instance that overflowed the host's call stack is replaced.
import * as first from "./sqlrender_wasm.js";

// D2E: the module is stored gzip-compressed and decompressed here (see README.md).
const wasmUrl = new URL("./sqlrender_wasm_bg.wasm.gz", import.meta.url);

async function compile() {
  let body;
  if (wasmUrl.protocol === "file:" && typeof Deno !== "undefined") {
    body = new Blob([await Deno.readFile(wasmUrl)]).stream();
  } else if (wasmUrl.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    body = new Blob([await readFile(wasmUrl)]).stream();
  } else {
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error(`cannot load ${wasmUrl}: ${response.status}`);
    body = response.body;
  }
  const bytes = await new Response(body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return WebAssembly.compile(bytes);
}

const compiled = await compile();
first.initSync({ module: compiled });

let glue = first;
// A host stack overflow in the middle of a call leaves the instance's own stack pointer and
// allocator state inconsistent, so it is never used again: the next instance is prepared at once
// (a fresh copy of the glue module, which holds the instance's state) and replaces it.
let poisoned = false;
let generation = 0;
let spare = null;
let spareReady = null;

function prepareSpare() {
  if (spare) return spare;
  const attempt = import(`./sqlrender_wasm.js?instance=${++generation}`).then((g) => {
    g.initSync({ module: compiled });
    spareReady = g;
    return g;
  });
  spare = attempt;
  // A failed attempt is forgotten so the next call or reinitialize() tries again; the call that
  // started it has nobody to report to, so its rejection is handled here (reinitialize()
  // awaits the promise and sees it).
  attempt.catch(() => {
    if (spare === attempt) spare = null;
  });
  return attempt;
}

function swapIn() {
  glue = spareReady;
  spare = null;
  spareReady = null;
  poisoned = false;
}

/** Waits until a poisoned instance has been replaced (a no-op otherwise). */
export async function reinitialize() {
  if (!poisoned) return;
  await prepareSpare();
  swapIn();
}

export class SqlRenderError extends Error {
  constructor({ kind, message, construct }) {
    super(message);
    this.name = "SqlRenderError";
    this.kind = kind;
    if (construct !== undefined) this.construct = construct;
  }
}

const STACK_OVERFLOW = /call stack|too much recursion/i;

function call(fn, args) {
  if (poisoned) {
    if (!spareReady) {
      prepareSpare();
      throw new SqlRenderError({
        kind: "InstanceUnusable",
        message:
          "the WebAssembly instance overflowed the call stack and is being replaced; retry, or await reinitialize()",
      });
    }
    swapIn();
  }
  try {
    return glue[fn](...args);
  } catch (e) {
    if (e && typeof e === "object" && typeof e.kind === "string") {
      throw new SqlRenderError(e);
    }
    if (e instanceof RangeError && STACK_OVERFLOW.test(e.message)) {
      poisoned = true;
      prepareSpare();
      throw new SqlRenderError({ kind: "TooDeep", message: String(e.message) });
    }
    throw e;
  }
}

export function translate(sql, target, options) {
  return call("translateRaw", [sql, target, options]);
}

export function translateFrom(sql, source, target, options) {
  return call("translateFromRaw", [sql, source, target, options]);
}

export function supportedDialects() {
  return call("supportedDialects", []);
}

/** For tests: translate without the nesting check, to force a real stack overflow. */
export function translateUncheckedForTests(sql, target, options) {
  return call("translateUncheckedForTests", [sql, target, options]);
}

/** For tests: whether the current instance overflowed and has not been replaced yet. */
export function isPoisonedForTests() {
  return poisoned;
}
