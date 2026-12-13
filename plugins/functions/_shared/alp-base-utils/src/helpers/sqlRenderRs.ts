// Translation of D2E's HANA SQL with sqlrender-rs (WebAssembly), selected by SQL_TRANSLATOR:
//   legacy (default)  the regex translator in hanaTranslation.ts
//   shadow            both run; the legacy result is used and the difference is logged
//   sqlrender-rs      sqlrender-rs only; a statement it cannot translate fails the query
//
// Logs carry the statement as D2E generated it (parameters as `?`), the parameter types and the
// construct sqlrender-rs names. They never carry parameter values.

export type SqlTranslatorMode = "legacy" | "shadow" | "sqlrender-rs";
export type SqlRenderTarget = "duckdb" | "postgresql";
type ParamType = "text" | "number" | "date" | "timestamp";

export interface TranslationParameter {
  value?: unknown;
  type?: string;
}

export interface SchemaNames {
  schemaName?: string;
  vocabSchemaName?: string;
  resultsSchemaName?: string;
}

export class SqlTranslationError extends Error {
  public readonly kind: string;
  public readonly construct?: string;

  constructor(kind: string, construct: string | undefined, target: string, detail: string) {
    super(`SQL translation to ${target} failed (${kind}): ${detail}`);
    this.name = "SqlTranslationError";
    this.kind = kind;
    if (construct !== undefined) this.construct = construct;
  }
}

export interface TranslatorLogEvent {
  event: "sql_translator_shadow" | "sql_translator_error";
  mode: SqlTranslatorMode;
  target: SqlRenderTarget;
  outcome: "same" | "different" | "error";
  paramTypes: string[];
  statement: string;
  legacy?: string;
  sqlrenderRs?: string;
  kind?: string;
  construct?: string;
}

const MODES: SqlTranslatorMode[] = ["legacy", "shadow", "sqlrender-rs"];
let warnedAboutMode = false;

export function getSqlTranslatorMode(): SqlTranslatorMode {
  const raw = (Deno.env.get("SQL_TRANSLATOR") ?? "").trim().toLowerCase();
  if (raw === "") return "legacy";
  if ((MODES as string[]).includes(raw)) return raw as SqlTranslatorMode;
  if (!warnedAboutMode) {
    warnedAboutMode = true;
    console.warn(`SQL_TRANSLATOR=${raw} is not one of ${MODES.join(", ")}; using legacy`);
  }
  return "legacy";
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

type SqlRenderModule = {
  translateFrom: (sql: string, source: string, target: string, options?: object) => string;
  reinitialize: () => Promise<void>;
};

let sqlRender: SqlRenderModule | null = null;
let loadError: unknown = null;
let loading: Promise<void> | null = null;

/** Loads the WebAssembly translator once. A failure is kept and reported by each translation. */
export function loadSqlRenderRs(): Promise<void> {
  if (!loading) {
    loading = import("../../../sqlrender-rs/index.js")
      .then((m) => {
        sqlRender = m as SqlRenderModule;
        loadError = null;
      })
      .catch((err) => {
        loadError = err;
        loading = null;
        console.error(`sqlrender-rs could not be loaded: ${err?.message ?? err}`);
      });
  }
  return loading;
}

export function toSqlRenderParamTypes(parameters?: TranslationParameter[]): ParamType[] {
  return (parameters ?? []).map((p) => {
    switch (p?.type) {
      case undefined:
      case "text":
      case "string":
        return "text";
      case "num":
      case "integer":
        return "number";
      case "time":
        return "date";
      case "datetime":
        return "timestamp";
      case "buffer":
        throw new SqlTranslationError(
          "Unsupported",
          "buffer parameter",
          "sqlrender-rs",
          "buffer parameter: binary parameters are not supported",
        );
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
    if (loadError) loadSqlRenderRs();
    throw new SqlTranslationError("NotLoaded", undefined, target, `sqlrender-rs is unavailable: ${reason}`);
  }
  const paramTypes = toSqlRenderParamTypes(parameters);
  try {
    return sqlRender.translateFrom(sql, "hana", target, {
      schemaPlaceholders: schemaPlaceholders(schemas),
      paramStyle: "dollar",
      paramTypes,
    });
  } catch (err) {
    if (err?.kind === "TooDeep" || err?.kind === "InstanceUnusable") {
      sqlRender.reinitialize().catch(() => undefined);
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

/**
 * Dispatches on SQL_TRANSLATOR. `legacy` is called lazily so the sqlrender-rs mode never runs
 * the regex translator.
 */
export function translateHana(
  sql: string,
  target: SqlRenderTarget,
  schemas: SchemaNames,
  parameters: TranslationParameter[] | undefined,
  legacy: () => string,
): string {
  const mode = getSqlTranslatorMode();
  if (mode === "legacy") return legacy();

  const paramTypes = (parameters ?? []).map((p) => p?.type ?? "text");
  if (mode === "sqlrender-rs") {
    try {
      return translateWithSqlRenderRs(sql, target, schemas, parameters);
    } catch (err) {
      logTranslatorEvent({
        event: "sql_translator_error",
        mode,
        target,
        outcome: "error",
        paramTypes,
        statement: sql,
        kind: err?.kind,
        construct: err?.construct,
      });
      throw err;
    }
  }

  const legacySql = legacy();
  try {
    const translated = translateWithSqlRenderRs(sql, target, schemas, parameters);
    const same = sameStatement(legacySql, translated);
    logTranslatorEvent({
      event: "sql_translator_shadow",
      mode,
      target,
      outcome: same ? "same" : "different",
      paramTypes,
      statement: sql,
      ...(same ? {} : { legacy: legacySql, sqlrenderRs: translated }),
    });
  } catch (err) {
    logTranslatorEvent({
      event: "sql_translator_shadow",
      mode,
      target,
      outcome: "error",
      paramTypes,
      statement: sql,
      kind: err?.kind,
      construct: err?.construct,
    });
  }
  return legacySql;
}

if (getSqlTranslatorMode() !== "legacy") {
  await loadSqlRenderRs();
}
