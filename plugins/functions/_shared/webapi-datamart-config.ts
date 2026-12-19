// The options the flow honours, under the names it reads. The flow drops the
// snake_case spellings without an error, so they are refused here.
const SNAPSHOT_CONFIG_KEYS = new Set([
  "tableConfig",
  "patientsToBeCopied",
  "timestamp",
]);

const isStringArray = (v: unknown): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

const isPatientId = (p: unknown): boolean =>
  (typeof p === "number" && Number.isSafeInteger(p)) ||
  (typeof p === "string" && /^\d+$/.test(p));

// The shape the data mart dialog sends: a date, optionally with a time.
// Keep in step with _TIMESTAMP_FILTER in
// plugins/flows/base/create_cachedb_file_plugin/chunk_utils.py, which parses
// the same value in the flow (and is the looser of the two).
const TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?$/;

function isValidTimestamp(value: string): boolean {
  const m = TIMESTAMP_PATTERN.exec(value);
  if (!m) return false;
  const [y, mo, d, h = 0, mi = 0, sec = 0] = m.slice(1).map((x) => Number(x ?? 0));
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d && h < 24 && mi < 60 && sec < 60;
}

// Why a snapshot config of a WebAPI data mart would fail the flow or lose a
// filter, or null when it is sound. A missing config (undefined or null) is sound.
export function getSnapshotConfigError(config: unknown): string | null {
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
  // The flow reads an empty list as "no table filter", which copies everything.
  if (Array.isArray(c.tableConfig) && c.tableConfig.length === 0) {
    return "snapshotCopyConfig.tableConfig must not be empty. Omit it to copy every table";
  }
  // The flow reads an empty column list as "all columns".
  if (
    Array.isArray(c.tableConfig) &&
    c.tableConfig.some((t) => t.columnsToBeCopied.length === 0)
  ) {
    return "snapshotCopyConfig.tableConfig columnsToBeCopied must not be empty. Omit the table to skip it, or list its columns";
  }
  if (
    c.patientsToBeCopied != null &&
    !(Array.isArray(c.patientsToBeCopied) &&
      c.patientsToBeCopied.every(isPatientId))
  ) {
    return "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids";
  }
  // The flow reads an empty list as "no patient filter", which copies every patient.
  if (Array.isArray(c.patientsToBeCopied) && c.patientsToBeCopied.length === 0) {
    return "snapshotCopyConfig.patientsToBeCopied must not be empty. Omit it to copy every patient";
  }
  if (c.timestamp != null) {
    if (typeof c.timestamp !== "string") {
      return "snapshotCopyConfig.timestamp must be a string";
    }
    if (!isValidTimestamp(c.timestamp)) {
      return "snapshotCopyConfig.timestamp must be a date such as 2010-01-01 23:59:59";
    }
  }
  return null;
}
