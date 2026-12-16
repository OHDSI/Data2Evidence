import { DbDialect } from "./const.ts";

// The options the flow honours, under the names it reads. The flow drops the
// snake_case spellings without an error, so they are refused here.
const SNAPSHOT_CONFIG_KEYS = new Set([
  "tableConfig",
  "patientsToBeCopied",
  "timestamp",
]);

const isStringArray = (v: unknown): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

// Why a snapshot config would fail the flow or lose a filter, or null when it
// is sound. Checked before any row is written.
function getSnapshotConfigError(config: unknown): string | null {
  if (config == null) return null;
  if (typeof config !== "object" || Array.isArray(config)) {
    return "snapshotCopyConfig must be an object";
  }
  const c = config as Record<string, unknown>;
  const unknownKey = Object.keys(c).find((k) => !SNAPSHOT_CONFIG_KEYS.has(k));
  if (unknownKey) {
    return `snapshotCopyConfig.${unknownKey} is not supported. Use tableConfig, patientsToBeCopied or timestamp`;
  }
  if (
    c.tableConfig != null &&
    !(Array.isArray(c.tableConfig) &&
      c.tableConfig.every((t) =>
        t != null && typeof t.tableName === "string" &&
        isStringArray(t.columnsToBeCopied)
      ))
  ) {
    return "snapshotCopyConfig.tableConfig must be a list of { tableName, columnsToBeCopied }";
  }
  if (
    c.patientsToBeCopied != null &&
    !(Array.isArray(c.patientsToBeCopied) &&
      c.patientsToBeCopied.every((p) => Number.isInteger(Number(p)) && p !== ""))
  ) {
    return "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids";
  }
  if (c.timestamp != null && typeof c.timestamp !== "string") {
    return "snapshotCopyConfig.timestamp must be a string";
  }
  return null;
}

// Why a data mart cannot be created from this parent, or null when it can.
// Checked before any row is written.
export function getDatamartCreationError(
  parent: {
    type?: string;
    dialect?: string;
    schemaName?: string;
    resultsSchemaName?: string;
  },
  snapshotCopyConfig: unknown,
  requestedType?: string,
): string | null {
  if (parent.type !== "webapi") {
    return "Data marts can only be created from WebAPI datasets";
  }
  if (parent.dialect === DbDialect.Hana) {
    return "Data marts cannot be created from HANA datasets";
  }
  const schemaName = parent.schemaName?.trim();
  if (!schemaName) {
    return "The dataset has no CDM schema to copy";
  }
  const resultsSchemaName = parent.resultsSchemaName?.trim();
  if (
    !resultsSchemaName ||
    resultsSchemaName.toLowerCase() === schemaName.toLowerCase()
  ) {
    return "The dataset needs a results schema that differs from its CDM schema";
  }
  if (requestedType != null && requestedType !== "omop") {
    return "A data mart of a WebAPI dataset must be an OMOP dataset";
  }
  return getSnapshotConfigError(snapshotCopyConfig);
}
