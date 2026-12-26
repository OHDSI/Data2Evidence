/* tslint:disable */
/* eslint-disable */

/**
 * Panics, which traps the module (`panic = abort`), so a test can check how the wrapper
 * handles a trap. Not part of the API.
 */
export function panicForTests(): void;

/**
 * The supported target dialect names.
 */
export function supportedDialects(): string[];

/**
 * Translates `sql` from engine `from` into engine `to` (`options.mode`: `"compatible"` by
 * default, `"preserving"` or `"exact"`); throws `{ kind, message, construct? }`. Returns
 * `{ statements, terminated, binds, columns, mode, admits }`; no parameter value is ever read
 * or returned.
 */
export function translateBetweenRaw(sql: string, from: string, to: string, options: any): any;

/**
 * Translates `sql` written in `source` (`"sql server"`, `"hana"`, `"duckdb"`, `"postgresql"` or
 * `"oracle"`) into `target`. `"duckdb"`, `"postgresql"` and `"oracle"` input throws
 * `Unsupported` for every known target: their translations are Exact, which needs the target's
 * catalog (the Rust API's `translate_duckdb_to_hana`, `translate_between`).
 */
export function translateFromRaw(sql: string, source: string, target: string, options: any): string;

/**
 * Translates OHDSI SQL into `target`; throws `{ kind, message, construct? }`.
 */
export function translateRaw(sql: string, target: string, options: any): string;

/**
 * [`translate_raw`] without the nesting check, so a test can force a host stack overflow.
 * Not part of the API.
 */
export function translateUncheckedForTests(sql: string, target: string, options: any): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly panicForTests: () => void;
    readonly supportedDialects: () => [number, number];
    readonly translateBetweenRaw: (a: number, b: number, c: number, d: number, e: number, f: number, g: any) => [number, number, number];
    readonly translateFromRaw: (a: number, b: number, c: number, d: number, e: number, f: number, g: any) => [number, number, number, number];
    readonly translateRaw: (a: number, b: number, c: number, d: number, e: any) => [number, number, number, number];
    readonly translateUncheckedForTests: (a: number, b: number, c: number, d: number, e: any) => [number, number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
