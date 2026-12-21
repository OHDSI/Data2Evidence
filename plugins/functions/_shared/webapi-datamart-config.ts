// The options the flow honours, under the names it reads. The flow drops the
// snake_case spellings without an error, so they are refused here.
const SNAPSHOT_CONFIG_KEYS = new Set([
  "tableConfig",
  "patientsToBeCopied",
  "timestamp",
]);

// Names a cohort whose patients the server resolves into patientsToBeCopied
// before the flow starts. The flow never reads it, so only the request that
// does the resolving may carry it.
const COHORT_DEFINITION_ID_KEY = "cohortDefinitionId";

// Cohort ids are 32-bit signed integers in the results schema, so anything
// larger can never name a cohort.
const MAX_COHORT_DEFINITION_ID = 2147483647;

export const isCohortDefinitionId = (v: unknown): boolean =>
  (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 &&
    v <= MAX_COHORT_DEFINITION_ID) ||
  (typeof v === "string" && /^\d+$/.test(v) &&
    Number(v) <= MAX_COHORT_DEFINITION_ID);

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

// Columns the flow filters each table on: the person id for a cohort, and the
// start (plus, for period tables, end) date column for a date. Mirrors
// CDM_COLUMN_FILTER_MAP in plugins/flows/base/create_cachedb_file_plugin/filter.py;
// tests/test_filter_columns_required.py there fails when the two differ.
// Keep one table per line in this JSON shape: that test parses it.
// BEGIN SNAPSHOT_FILTER_COLUMNS
// deno-fmt-ignore
const SNAPSHOT_FILTER_COLUMNS: Record<
  string,
  { patient: string | null; dates: string[] }
> = {
  "cohort": { "patient": null, "dates": ["cohort_start_date"] },
  "cohort_attribute": { "patient": null, "dates": ["cohort_start_date"] },
  "cohort_definition": { "patient": null, "dates": ["cohort_initiation_date"] },
  "condition_era": { "patient": "person_id", "dates": ["condition_era_start_date", "condition_era_end_date"] },
  "condition_occurrence": { "patient": "person_id", "dates": ["condition_start_datetime"] },
  "death": { "patient": "person_id", "dates": ["death_date"] },
  "device_exposure": { "patient": "person_id", "dates": ["device_exposure_start_datetime"] },
  "dose_era": { "patient": "person_id", "dates": ["dose_era_start_date", "dose_era_end_date"] },
  "drug_era": { "patient": "person_id", "dates": ["drug_era_start_date", "drug_era_end_date"] },
  "drug_exposure": { "patient": "person_id", "dates": ["drug_exposure_start_datetime"] },
  "episode": { "patient": "person_id", "dates": ["episode_start_date"] },
  "measurement": { "patient": "person_id", "dates": ["measurement_date"] },
  "note": { "patient": "person_id", "dates": ["note_date"] },
  "observation": { "patient": "person_id", "dates": ["observation_date"] },
  "observation_period": { "patient": "person_id", "dates": ["observation_period_start_date", "observation_period_end_date"] },
  "payer_plan_period": { "patient": "person_id", "dates": ["payer_plan_period_start_date", "payer_plan_period_end_date"] },
  "person": { "patient": "person_id", "dates": [] },
  "procedure_occurrence": { "patient": "person_id", "dates": ["procedure_datetime"] },
  "specimen": { "patient": "person_id", "dates": ["specimen_date"] },
  "visit_detail": { "patient": "person_id", "dates": ["visit_detail_start_date"] },
  "visit_occurrence": { "patient": "person_id", "dates": ["visit_start_date"] }
};
// END SNAPSHOT_FILTER_COLUMNS

// The columns of one listed table that a cohort or date filter needs but its
// column list leaves out.
function missingFilterColumns(
  table: string,
  columns: string[],
  hasCohort: boolean,
  hasDate: boolean,
): string[] {
  if (!Object.hasOwn(SNAPSHOT_FILTER_COLUMNS, table)) return [];
  // The flow reads ["*"] as every column, so nothing can be missing.
  if (columns.length === 1 && columns[0] === "*") return [];
  const mapped = SNAPSHOT_FILTER_COLUMNS[table];
  const needed = [
    ...(hasCohort && mapped.patient ? [mapped.patient] : []),
    ...(hasDate ? mapped.dates : []),
  ];
  const listed = new Set(columns.map((c) => c.toLowerCase()));
  return needed.filter((c) => !listed.has(c));
}

// Why a snapshot config of a WebAPI data mart would fail the flow or lose a
// filter, or null when it is sound. A missing config (undefined or null) is sound.
// cohortDefinitionId is refused unless the caller resolves it itself.
export function getSnapshotConfigError(
  config: unknown,
  options: { allowCohortDefinitionId?: boolean } = {},
): string | null {
  if (config == null) return null;
  if (typeof config !== "object" || Array.isArray(config)) {
    return "snapshotCopyConfig must be an object";
  }
  const c = config as Record<string, unknown>;
  const unknownKey = Object.keys(c).find((k) =>
    !SNAPSHOT_CONFIG_KEYS.has(k) &&
    !(options.allowCohortDefinitionId && k === COHORT_DEFINITION_ID_KEY)
  );
  if (unknownKey) {
    return `snapshotCopyConfig.${unknownKey} is not supported. Use tableConfig, patientsToBeCopied or timestamp`;
  }
  // A present key must hold an id, null included: the flow rejects null.
  if (COHORT_DEFINITION_ID_KEY in c) {
    if (!isCohortDefinitionId(c.cohortDefinitionId)) {
      return "snapshotCopyConfig.cohortDefinitionId must be an integer cohort id";
    }
    if (c.patientsToBeCopied != null) {
      return "snapshotCopyConfig.cohortDefinitionId and patientsToBeCopied cannot both be set. Send one of them";
    }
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
  // The table filter must include the columns the cohort and date filters use.
  // A cohort id counts as a cohort: the server turns it into a patient list.
  const hasCohort = c.patientsToBeCopied != null || c.cohortDefinitionId != null;
  if (
    Array.isArray(c.tableConfig) &&
    (hasCohort || c.timestamp != null)
  ) {
    const hasDate = c.timestamp != null;
    const problems: string[] = [];
    for (const t of c.tableConfig as { tableName: string; columnsToBeCopied: string[] }[]) {
      const missing = missingFilterColumns(t.tableName, t.columnsToBeCopied, hasCohort, hasDate);
      if (missing.length > 0) problems.push(`${t.tableName} must include ${missing.join(", ")}`);
    }
    if (problems.length > 0) {
      const when = [hasCohort && "a cohort", hasDate && "a date filter"]
        .filter(Boolean).join(" or ");
      return `snapshotCopyConfig.tableConfig: ${problems.join("; ")} when ${when} is set`;
    }
  }
  return null;
}
