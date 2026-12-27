// Translation of D2E's HANA SQL with sqlrender-rs (Trex native or WASM), selected by SQL_TRANSLATOR:
//   sqlrender-rs (default)  sqlrender-rs only; a statement it cannot translate fails the query
//   legacy                  the regex translator in hanaTranslation.ts
//   shadow                  both run; the legacy result is used and the difference is logged
// legacy and shadow remain selectable for one release. An unknown value falls back to legacy
// with a warning.
//
// Logs carry the statement shape (parameters as `?`, every quoted string literal replaced by
// `'?'`, since D2E inlines some values as literals), a hash of that redacted text, the
// parameter types and the construct sqlrender-rs names. They never carry parameter values.

import { loadBackend, type SqlRenderModule } from "./sqlRenderBackend.ts";

export type SqlTranslatorMode = "legacy" | "shadow" | "sqlrender-rs";
export type SqlRenderTarget = "duckdb" | "postgresql";
type ParamType = "text" | "number" | "date" | "timestamp" | "binary";

export interface TranslationParameter {
  value?: unknown;
  type?: string;
}

export interface SchemaNames {
  schemaName?: string;
  vocabSchemaName?: string;
  resultsSchemaName?: string;
}

const MARKER = "sql-translator";

/**
 * The message carries `[sql-translator kind=<K> construct="<X>"]` so the kind and construct
 * survive callers that rebuild the error from its message (trexsql's streaming path does).
 */
export class SqlTranslationError extends Error {
  public readonly kind: string;
  public readonly construct?: string;

  constructor(kind: string, construct: string | undefined, target: string, detail: string) {
    const marker = `[${MARKER} kind=${kind}${
      construct !== undefined ? ` construct=${JSON.stringify(construct)}` : ""
    }]`;
    super(`SQL translation to ${target} failed ${marker}: ${redactLiterals(detail)}`);
    this.name = "SqlTranslationError";
    this.kind = kind;
    if (construct !== undefined) this.construct = construct;
  }
}

/** Reads kind and construct back from a SqlTranslationError, or from an error rebuilt from its message. */
export function sqlTranslationErrorDetails(
  err: unknown,
): { kind: string; construct?: string } | null {
  const e = err as { name?: string; kind?: string; construct?: string; message?: string };
  if (e?.name === "SqlTranslationError" && typeof e.kind === "string") {
    return { kind: e.kind, ...(e.construct !== undefined ? { construct: e.construct } : {}) };
  }
  const m = /\[sql-translator kind=(\w+)(?: construct=("(?:[^"\\]|\\.)*"))?\]/.exec(
    String(e?.message ?? ""),
  );
  if (!m) return null;
  try {
    return { kind: m[1], ...(m[2] !== undefined ? { construct: JSON.parse(m[2]) } : {}) };
  } catch {
    return { kind: m[1] };
  }
}

/**
 * Replaces the content of every single-quoted string literal with `?` (`''` inside a literal is
 * an escaped quote) and every numeric literal with `?` (query-gen inlines numeric filter values,
 * `%f`, into the SQL). Double-quoted identifiers, digits inside names (`t1`) and parameter markers
 * (`$1`) are kept as written.
 */
export function redactLiterals(sql: string): string {
  if (typeof sql !== "string") throw new TypeError("SQL must be a string");
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      out += "'?'";
      i = j + 1;
    } else if (startsNumber(sql, i)) {
      let j = i;
      while (isDigit(sql[j])) j++;
      if (sql[j] === ".") {
        j++;
        while (isDigit(sql[j])) j++;
      }
      if (sql[j] === "e" || sql[j] === "E") {
        let k = j + 1;
        if (sql[k] === "+" || sql[k] === "-") k++;
        if (isDigit(sql[k])) {
          j = k;
          while (isDigit(sql[j])) j++;
        }
      }
      out += "?";
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

/** Whether a numeric literal starts at `i`: a digit, or `.` and a digit, not inside a name. */
function startsNumber(sql: string, i: number): boolean {
  if (!(isDigit(sql[i]) || (sql[i] === "." && isDigit(sql[i + 1])))) return false;
  const prev = sql[i - 1];
  return prev === undefined || !/[A-Za-z0-9_$#@.]/.test(prev);
}

let statementHashCalls = 0;

/** How often a statement hash was computed (tests: shadow mode hashes off the request path). */
export function statementHashCount(): number {
  return statementHashCalls;
}

/**
 * Groups log events by statement. It hashes the redacted text (never inlined literal values)
 * with two 32-bit FNV-1a lanes: a grouping key, not a cryptographic digest.
 */
function statementHash(redacted: string): string {
  if (typeof redacted !== "string") throw new TypeError("SQL must be a string");
  statementHashCalls++;
  let a = 0x811c9dc5;
  let b = 0x050c5d1f;
  for (let i = 0; i < redacted.length; i++) {
    const c = redacted.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
  return (hex(a) + hex(b)).slice(0, 12);
}

export interface TranslatorLogEvent {
  event: "sql_translator_shadow" | "sql_translator_error";
  mode: SqlTranslatorMode;
  target: SqlRenderTarget;
  outcome: "same" | "different" | "error";
  paramTypes: string[];
  /** The HANA statement with string literals redacted. */
  statement: string;
  /** First 12 hex digits of the SHA-256 of the statement as generated, for correlation. */
  statementHash: string;
  legacy?: string;
  sqlrenderRs?: string;
  kind?: string;
  construct?: string;
}

const MODES: SqlTranslatorMode[] = ["legacy", "shadow", "sqlrender-rs"];
let warnedAboutMode = false;

export function getSqlTranslatorMode(): SqlTranslatorMode {
  const raw = (Deno.env.get("SQL_TRANSLATOR") ?? "").trim().toLowerCase();
  if (raw === "") return "sqlrender-rs";
  if ((MODES as string[]).includes(raw)) return raw as SqlTranslatorMode;
  if (!warnedAboutMode) {
    warnedAboutMode = true;
    console.warn(`SQL_TRANSLATOR=${raw} is not one of ${MODES.join(", ")}; using legacy`);
  }
  return "legacy";
}

/**
 * Whether the SQL that DuckDB and PostgreSQL execute is sqlrender-rs's translation
 * (SQL_TRANSLATOR=sqlrender-rs). Legacy and shadow execute the regex translator's output, which
 * some call sites work around by writing target SQL instead of HANA; those sites write HANA only
 * when this is true.
 */
export function sqlRenderRsExecutes(): boolean {
  return getSqlTranslatorMode() === "sqlrender-rs";
}

let logSink: (event: TranslatorLogEvent) => void = (event) => {
  const line = JSON.stringify(event);
  if (event.outcome === "same") console.log(line);
  else console.warn(line);
};

/** Replaces where translator events go (tests); returns the previous sink. */
export function setTranslatorLogSink(
  sink: (event: TranslatorLogEvent) => void,
): (event: TranslatorLogEvent) => void {
  const previous = logSink;
  logSink = sink;
  return previous;
}

export function logTranslatorEvent(event: TranslatorLogEvent) {
  try {
    logSink(event);
  } catch {
    // Logging must never change the query's outcome.
  }
}

let sqlRender: SqlRenderModule | null = null;
let loadError: unknown = null;
let loading: Promise<void> | null = null;
let lastLoadAttempt = 0;
const LOAD_RETRY_MS = 60_000;

/**
 * Loads the selected translator. After a failure it is retried at most once per minute, and
 * each failed attempt is logged once.
 */
export function loadSqlRenderRs(): Promise<void> {
  if (sqlRender) return Promise.resolve();
  if (loading) return loading;
  if (loadError && Date.now() - lastLoadAttempt < LOAD_RETRY_MS) return Promise.resolve();
  lastLoadAttempt = Date.now();
  const started = performance.now();
  loading = loadBackend()
    .then(({ translator, backend, revision }) => {
      sqlRender = translator;
      loadError = null;
      const elapsed = Math.round(performance.now() - started);
      console.info(`sqlrender-rs loaded in ${elapsed} ms backend=${backend} revision=${revision ?? "vendored"}`);
    })
    .catch((err) => {
      loadError = err;
      console.error(`sqlrender-rs could not be loaded: ${err?.message ?? err}`);
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function toSqlRenderParamTypes(
  parameters?: TranslationParameter[],
  target: SqlRenderTarget = "duckdb",
): ParamType[] {
  return (parameters ?? []).map((p) => {
    switch (p?.type) {
      case undefined:
      case "text":
      case "string":
        return "text";
      case "num":
      case "integer":
        return "number";
      // `%t` carries dates and full ISO timestamps (query-gen filters on date attributes, config
      // Created/Modified on LONGDATE columns). Mirror legacy per target: DuckDB casts to DATE,
      // PostgreSQL leaves the parameter uncast so the column type decides (a DATE cast there
      // would drop the time of day of config timestamps).
      case "time":
        return target === "postgresql" ? "text" : "date";
      case "datetime":
        return "timestamp";
      case "buffer":
        return "binary";
      default:
        throw new SqlTranslationError(
          "Unsupported",
          `${p.type} parameter`,
          "sqlrender-rs",
          `${p.type} parameter: unknown parameter type`,
        );
    }
  });
}

function schemaPlaceholders({ schemaName, vocabSchemaName, resultsSchemaName }: SchemaNames) {
  const placeholders: Record<string, string> = {};
  if (schemaName) placeholders.SCHEMA = schemaName;
  if (vocabSchemaName) placeholders.VOCAB_SCHEMA = vocabSchemaName;
  if (resultsSchemaName) placeholders.RESULT_SCHEMA = resultsSchemaName;
  return placeholders;
}

/** Translates one HANA statement with sqlrender-rs; every failure is a SqlTranslationError. */
export function translateWithSqlRenderRs(
  sql: string,
  target: SqlRenderTarget,
  schemas: SchemaNames,
  parameters?: TranslationParameter[],
): string {
  if (!sqlRender) {
    const reason = loadError ? (loadError as Error)?.message ?? String(loadError) : "not loaded";
    if (loadError) loadSqlRenderRs().catch(() => undefined);
    throw new SqlTranslationError("NotLoaded", undefined, target, `sqlrender-rs is unavailable: ${reason}`);
  }
  const paramTypes = toSqlRenderParamTypes(parameters, target);
  try {
    return sqlRender.translateFrom(sql, "hana", target, {
      schemaPlaceholders: schemaPlaceholders(schemas),
      paramStyle: "dollar",
      paramTypes,
    });
  } catch (cause) {
    const err = cause as { kind?: string; construct?: string; message?: string };
    if (err?.kind === "TooDeep" || err?.kind === "InstanceUnusable") {
      sqlRender.reinitialize?.().catch(() => undefined);
    }
    throw new SqlTranslationError(
      err?.kind ?? "Other",
      err?.construct,
      target,
      err?.message ?? String(err),
    );
  }
}

function sameStatement(a: string, b: string) {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
}

const pendingShadowWork = new Set<Promise<void>>();

/** Resolves once every deferred shadow comparison has run (tests). */
export async function flushShadowWork(): Promise<void> {
  while (pendingShadowWork.size > 0) await Promise.all([...pendingShadowWork]);
}

function deferShadowWork(work: () => void) {
  const done: Promise<void> = new Promise((resolve) =>
    setTimeout(() => {
      try {
        work();
      } finally {
        resolve();
      }
    }, 0)
  );
  pendingShadowWork.add(done);
  done.then(() => pendingShadowWork.delete(done));
}

const nativeStatements = new Set<string>();

/**
 * Marks a statement written in the target engine's own SQL (not HANA), such as DuckDB's
 * `CALL postgres_clear_cache()`: translation returns it unchanged in every mode, and shadow mode
 * logs nothing for it. Wrap the constant statement at the call site, e.g.
 * `connection.executeQuery(nativeSql("CALL postgres_clear_cache();"), [], cb)`; the connection
 * passes the string to the translator, which looks it up by its exact text.
 */
export function nativeSql(sql: string): string {
  nativeStatements.add(sql);
  return sql;
}

/**
 * Dispatches on SQL_TRANSLATOR. `legacy` is called lazily so the sqlrender-rs mode never runs
 * the regex translator. In shadow mode sqlrender-rs, the redaction and the hash run after the
 * legacy result is returned; the request path only snapshots the parameter types.
 */
export function translateHana(
  sql: string,
  target: SqlRenderTarget,
  schemas: SchemaNames,
  parameters: TranslationParameter[] | undefined,
  legacy: () => string,
): string {
  if (nativeStatements.has(sql)) return sql;
  const mode = getSqlTranslatorMode();
  if (mode === "legacy") return legacy();

  // Bytes passed without a type (a Node Buffer is a Uint8Array) are binary parameters too.
  const typesOnly = (parameters ?? []).map((p) => ({
    type: p?.type ?? (p?.value instanceof Uint8Array ? "buffer" : undefined),
  }));
  const paramTypes = typesOnly.map((p) => p.type ?? "text");
  const eventBase = () => {
    const statement = redactLiterals(sql);
    return { mode, target, paramTypes, statement, statementHash: statementHash(statement) };
  };

  if (mode === "sqlrender-rs") {
    try {
      return translateWithSqlRenderRs(sql, target, schemas, typesOnly);
    } catch (err) {
      logTranslatorEvent({
        event: "sql_translator_error",
        ...eventBase(),
        outcome: "error",
        ...sqlTranslationErrorDetails(err),
      });
      throw err;
    }
  }

  const legacySql = legacy();
  const schemaNames = { ...schemas };
  deferShadowWork(() => {
    const base = eventBase();
    try {
      const translated = translateWithSqlRenderRs(sql, target, schemaNames, typesOnly);
      const same = sameStatement(legacySql, translated);
      logTranslatorEvent({
        event: "sql_translator_shadow",
        ...base,
        outcome: same ? "same" : "different",
        ...(same
          ? {}
          : { legacy: redactLiterals(legacySql), sqlrenderRs: redactLiterals(translated) }),
      });
    } catch (err) {
      logTranslatorEvent({
        event: "sql_translator_shadow",
        ...base,
        outcome: "error",
        ...sqlTranslationErrorDetails(err),
      });
    }
  });
  return legacySql;
}

if (getSqlTranslatorMode() !== "legacy") {
  await loadSqlRenderRs();
}
