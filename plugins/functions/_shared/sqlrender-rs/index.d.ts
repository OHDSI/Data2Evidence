export interface TranslateOptions {
  /** Schema for emulated temp tables. */
  tempEmulationSchema?: string;
  /** 8 characters, a letter first, then a-z0-9. Random per module instance when omitted. */
  sessionId?: string;
  /** HANA input: values of `$$NAME$$` schema placeholders, by name without the `$$`. */
  schemaPlaceholders?: Record<string, string>;
  /** HANA input: how `?` parameters are written; `"question"` by default. */
  paramStyle?: "question" | "dollar";
  /**
   * HANA input: the type of each `?` parameter, in order; the rest are `"text"`. `"date"` and
   * `"timestamp"` are cast; `"binary"` (bytes, e.g. a Node `Buffer`) is never cast.
   */
  paramTypes?: Array<"text" | "number" | "date" | "timestamp" | "binary">;
}

/**
 * The dialects `translateFrom` reads. Only `"sql server"` (OHDSI SQL) and `"hana"` translate to
 * the targets `supportedDialects()` lists; `"duckdb"`, `"postgresql"` and `"oracle"` input
 * throws `Unsupported` there (their translations are Exact: `translateBetween`).
 */
export type SourceDialect = "sql server" | "hana" | "duckdb" | "postgresql" | "oracle";

export type ErrorKind =
  | "UnknownDialect"
  | "UnsupportedDialect"
  | "InvalidSessionId"
  | "MultipleStatements"
  | "Parse"
  | "Engine"
  | "InvalidOption"
  | "Unsupported"
  | "InstanceUnusable"
  | "TooDeep"
  | "Other";

export class SqlRenderError extends Error {
  kind: ErrorKind;
  /** The construct an unsupported-construct error names, when it has one. */
  construct?: string;
}

/**
 * Translates `sql` written in `source` into `target`. `"sql server"` is OHDSI SQL, as `translate`
 * reads it. A HANA construct without a verified translation throws kind `Unsupported` with
 * `construct`.
 */
export function translateFrom(
  sql: string,
  source: SourceDialect,
  target: string,
  options?: TranslateOptions,
): string;

/** Translates OHDSI SQL (T-SQL with parameters already rendered) into `target`. */
export function translate(
  sql: string,
  target: string,
  options?: TranslateOptions,
): string;

/** A neutral type name: `"bool"`, `"int8"`..`"int128"`, `"uint8"`.., `"decimal(10,2)"`, `"float64"`, `"text(30)"`, `"char(8)"`, `"date"`, `"time"`, `"timestamp(6)"`, `"opaque(NAME)"`. */
export type NeutralType = string;

/** A column of the target's catalog, read by `mode: "exact"`. */
export interface CatalogColumn {
  schema: string;
  table: string;
  column: string;
  /** The target's name of the type (HANA: `DATA_TYPE_NAME`, such as `"INTEGER"`). */
  type: string;
  /** The type the source engine sees, when the caller knows it. */
  sourceType?: NeutralType;
}

export interface TranslateBetweenOptions extends TranslateOptions {
  /** `"compatible"` (default): SqlRender's output, OHDSI SQL input only. */
  mode?: "compatible" | "preserving" | "exact";
  /** The target's catalog, for `"exact"`. */
  catalog?: CatalogColumn[];
  /** The name the source gives the target's catalog in `alias.schema.table` (`"exact"`). */
  catalogAlias?: string;
  /** The schema a table name without one binds to (`"exact"`). */
  defaultSchema?: string;
  /** The neutral type of each positional parameter (`$1`, `?`), in order. */
  params?: NeutralType[];
  /** How the result's columns are named in `"exact"`: as written (default). */
  output?: "positional" | "asWritten";
  /** `"preserving"`: retry in `"preserving"` what `"exact"` declines. */
  fallback?: "decline" | "preserving";
}

/** What the parameters' values must be for an `"exact"` translation to hold. */
export interface ValueRule {
  type: NeutralType;
  used: boolean;
  ascii: boolean;
  maxTextUnits: number | null;
}

export interface Translated {
  /** The target's statements, each without its final `;`. */
  statements: string[];
  /** Whether the joined statements end in `;`. */
  terminated: boolean;
  /** For each parameter marker of the output, the index of the input parameter it binds. */
  binds: number[];
  /** The result's column count, when known (`"exact"`). */
  columns: number | null;
  /** The mode that ran (`"preserving"` when `"exact"` fell back or had no catalog). */
  mode: "compatible" | "preserving" | "exact";
  admits: ValueRule[];
}

/**
 * Translates `sql` from engine `from` into engine `to` (engine names as `supportedDialects`
 * and `"hana"`). No parameter value is ever passed in or returned.
 */
export function translateBetween(
  sql: string,
  from: string,
  to: string,
  options?: TranslateBetweenOptions,
): Translated;

export function supportedDialects(): string[];

/**
 * Resolves once an instance that overflowed the call stack or trapped has been replaced. Calls
 * made after the replacement is ready (normally a few milliseconds) work without it.
 */
export function reinitialize(): Promise<void>;
