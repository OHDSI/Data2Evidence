// Loads the WebAssembly module (Deno or Node) and wraps the raw exports: failures are thrown as
// SqlRenderError, and an instance that overflowed the host's call stack or trapped is replaced.
import * as first from "./sqlrender_wasm.js";

// D2E: the module is embedded gzip-compressed and base64-encoded in a JS module, so it is part
// of the module graph wherever the functions are bundled or copied (see README.md).
import { take as takeWasmGzBase64 } from "./sqlrender_wasm_bg.wasm.gz.js";

function decodeBase64(b64) {
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(b64);
  const text = atob(b64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

async function compile() {
  const gz = decodeBase64(takeWasmGzBase64());
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
  return WebAssembly.compile(await new Response(stream).arrayBuffer());
}

const compiled = await compile();
first.initSync({ module: compiled });

let glue = first;
// A host stack overflow or a trap (a Rust panic aborts on WebAssembly) in the middle of a call
// leaves the instance's stack pointer, allocator and thread-local state inconsistent, so it is
// never used again: the next instance is prepared at once (a fresh copy of the glue module, which
// holds the instance's state) and replaces it.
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
  // D2E: concurrent callers await the same spare; only the first installs it (a second swapIn()
  // would install null and break every later call).
  if (poisoned && spareReady) swapIn();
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
          "the WebAssembly instance failed (call stack overflow or trap) and is being replaced; retry, or await reinitialize()",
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
    if (e instanceof WebAssembly.RuntimeError) {
      poisoned = true;
      prepareSpare();
      throw new SqlRenderError({
        kind: "Engine",
        message: `the WebAssembly module trapped (${e.message}); the instance is being replaced`,
      });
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

/**
 * Translates `sql` from engine `from` into engine `to`; returns
 * `{ statements, terminated, binds, columns, mode, admits }`.
 */
export function translateBetween(sql, from, to, options) {
  return call("translateBetweenRaw", [sql, from, to, options]);
}

export function supportedDialects() {
  return call("supportedDialects", []);
}

/** For tests: translate without the nesting check, to force a real stack overflow. */
export function translateUncheckedForTests(sql, target, options) {
  return call("translateUncheckedForTests", [sql, target, options]);
}

/** For tests: traps the module (a Rust panic). */
export function panicForTests() {
  return call("panicForTests", []);
}

/** For tests: whether the current instance failed and has not been replaced yet. */
export function isPoisonedForTests() {
  return poisoned;
}
