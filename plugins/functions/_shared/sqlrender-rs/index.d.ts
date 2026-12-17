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

/** The dialects `translateFrom` reads. */
export type SourceDialect = "sql server" | "hana";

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

export function supportedDialects(): string[];

/**
 * Resolves once an instance that overflowed the call stack or trapped has been replaced. Calls
 * made after the replacement is ready (normally a few milliseconds) work without it.
 */
export function reinitialize(): Promise<void>;
