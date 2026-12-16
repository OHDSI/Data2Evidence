// The options the flow honours, under the names it reads. The flow drops the
// snake_case spellings without an error, so they are refused here.
const SNAPSHOT_CONFIG_KEYS = new Set([
  "tableConfig",
  "patientsToBeCopied",
  "timestamp",
]);

const isStringArray = (v: unknown): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

// The shape the data mart dialog sends: a date, optionally with a time.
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
  if (
    c.patientsToBeCopied != null &&
    !(Array.isArray(c.patientsToBeCopied) &&
      c.patientsToBeCopied.every((p) => Number.isInteger(Number(p)) && p !== ""))
  ) {
    return "snapshotCopyConfig.patientsToBeCopied must be a list of integer patient ids";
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
