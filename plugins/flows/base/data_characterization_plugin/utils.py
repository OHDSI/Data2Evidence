import pandas as pd
from re import match, sub
from pathlib import Path
from sqlalchemy import text


def get_failed_analysis_ids(output_folder: str) -> list[int] | None:
    """
    Get the list of failed analysis IDs from the output folder.
    """
    error_files = list(Path(output_folder).glob("achillesError_*.txt"))
    failed_ids = [int(file.stem.split("_")[-1]) for file in error_files if file.is_file()]

    sorted_failed_ids = sorted(failed_ids)

    return sorted_failed_ids if sorted_failed_ids else None


def failed_analysis_ids_to_str(failed_ids: list[int]) -> str:
    """
    Convert the list of failed analysis IDs to a comma separated string.
    """
    failed_ids_str = ",".join(map(str, failed_ids))
    return failed_ids_str


def exclude_failed_analysis_ids(exclude_analysis_ids: str, failed_ids: list[int]) -> str:
    """
    Add the failed analysis IDs to a comma separated exclusion list.
    """
    excluded = [item.strip() for item in str(exclude_analysis_ids or "").split(",") if item.strip()]
    for failed_id in failed_ids:
        if str(failed_id) not in excluded:
            excluded.append(str(failed_id))
    return ",".join(excluded)


def run_sql_statements(engine, sql_script: str, is_ignorable_error=lambda e: False) -> None:
    """
    Run a `;`-separated script in one transaction and commit it.

    `engine.begin()` commits on exit and rolls back if a statement raises. Closing
    the connection inside the block instead rolls the whole script back while the
    caller still sees success, which is how DC lost concept_hierarchy.
    """
    with engine.begin() as conn:
        for statement in sql_script.strip().split(";"):
            if not statement.strip():
                continue
            try:
                conn.execute(text(statement))
            except Exception as e:
                if is_ignorable_error(e):
                    continue
                raise


def is_safe_schema_name(schema: str) -> bool:
    # Allow leading underscore (cache_ids from sanitized UUIDs) and a single catalog.schema pair.
    return match(r"^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?$", schema) is not None


def get_cdm_source(
    dbdao, schema: str, *, use_trex_connection: bool = False, is_hana: bool = False
) -> str | None:
    """
    Get the cdm_source_abbreviation from the cdm_source table.
    """
    if use_trex_connection:
        if is_hana:
            # HANA datasets go through trex pgwire's HANA passthrough, which ships the
            # literal query to HANA. HANA folds unquoted identifiers to UPPER-CASE, so the
            # table must be referenced UNQUOTED (quoted "cdm_source" would not match the
            # actual CDM_SOURCE table). No DuckDB catalog prefix — meaningless to HANA.
            sql = f'SELECT cdm_source_abbreviation FROM "{schema}".cdm_source'
        else:
            catalog = getattr(dbdao, "cache_id", None) or dbdao.database_code
            sql = f'SELECT cdm_source_abbreviation FROM "{catalog}"."{schema}"."cdm_source"'
        value = dbdao.execute_sql(
            sql,
            fetch=True,
        )
        return value[0][0] if value else None
    return dbdao.get_value(
        schema=schema, table="cdm_source", column="cdm_source_abbreviation"
    )


def get_export_to_ares_output_path(
    output_folder: str, cdm_source_abbreviation: str
) -> str:
    """
    Get the path to the exportToAres output folder.
    """

    ares_path = Path(output_folder) / cdm_source_abbreviation[:25]
    cdm_release_date = next(Path(ares_path).iterdir()).name
    return str(ares_path / cdm_release_date)


def get_export_to_ares_results_from_file(ares_output_path: str) -> dict:
    # export_to_ares creates many csv files, but now we are only interested in saving results from records-by-domain.csv
    # Read records-by-domain.csv and parse csv into json
    file_name = "records-by-domain"
    df = pd.read_csv(Path(ares_output_path) / f"{file_name}.csv")
    df = df.rename(columns={"count_records": "countRecords"})

    data = {
        "exportToAres": {
            "cdmReleaseDate": Path(ares_output_path).name,
            file_name: df.to_dict(orient="records"),
        }
    }

    return data


def get_error_message(error_file_name: str, error_path: str | None) -> str | None:
    """
    Get the error message from the error file if it exists.
    """
    if error_path is None:
        error_path = Path.cwd()
    error_file = Path(error_path) / error_file_name
    if error_file.exists():
        with error_file.open("r") as f:
            return f.read()
    return None


def _error_signature(content: str) -> str:
    """Normalize an Achilles error report so the same failure across many analyses groups together."""
    lines = content.splitlines()
    message = next(
        (lines[i + 1].strip() for i, line in enumerate(lines)
         if line.strip() == "Error:" and i + 1 < len(lines) and lines[i + 1].strip()),
        next((line.strip() for line in lines if line.strip()), "unknown error"),
    )
    message = sub(r"\(Query:.*", "", message)
    return sub(r"\d+", "N", message)[:250]


def get_analysis_error_details(
    output_folder: str, max_groups: int = 8, sample_chars: int = 2000
) -> str | None:
    """Group the per-analysis Achilles error reports by root error for logging, with one sample each."""
    error_files = sorted(
        Path(output_folder).glob("achillesError_*.txt"),
        key=lambda f: int(f.stem.split("_")[-1]),
    )
    if not error_files:
        return None

    groups: dict[str, dict] = {}
    for error_file in error_files:
        try:
            content = error_file.read_text()
        except OSError:
            continue
        analysis_id = error_file.stem.split("_")[-1]
        group = groups.setdefault(_error_signature(content), {"ids": [], "sample": content})
        group["ids"].append(analysis_id)

    header = f"{len(error_files)} analysis error report(s), {len(groups)} distinct error(s):"
    sections = [header]
    for group in list(groups.values())[:max_groups]:
        ids = ",".join(group["ids"])
        sections.append(f"\n[analyses {ids}]\n{group['sample'].strip()[:sample_chars]}")
    if len(groups) > max_groups:
        sections.append(f"\n... and {len(groups) - max_groups} more distinct error group(s)")
    return "\n".join(sections)


def get_achilles_log_tail(output_folder: str, max_lines: int = 60) -> str | None:
    """
    Return the tail of Achilles' execution log (log_achilles.txt) for debugging context.
    """
    log_file = Path(output_folder) / "log_achilles.txt"
    if not log_file.exists():
        return None
    try:
        lines = log_file.read_text(errors="replace").splitlines()
    except OSError:
        return None
    return "\n".join(lines[-max_lines:])


# Every table an Achilles/WebAPI results schema can hold. In the legacy trex mode DC
# owns a throwaway results schema per run, so it clears all of them before rebuilding.
RESULTS_SCHEMA_TABLES = [
    # "cohort",
    "cohort_censor_stats",
    "cohort_inclusion",
    "cohort_inclusion_result",
    "cohort_inclusion_stats",
    "cohort_summary_stats",
    "cohort_cache",
    "cohort_censor_stats_cache",
    "cohort_inclusion_result_cache",
    "cohort_inclusion_stats_cache",
    "cohort_summary_stats_cache",
    "feas_study_inclusion_stats",
    "feas_study_index_stats",
    "feas_study_result",
    "heracles_analysis",
    "heracles_heel_results",
    "heracles_results",
    "heracles_results_dist",
    "heracles_periods",
    "cohort_sample_element",
    "ir_analysis_dist",
    "ir_analysis_result",
    "ir_analysis_strata_stats",
    "ir_strata",
    "cc_results",
    "cc_temporal_results",
    "cc_temporal_annual_results",
    "pathway_analysis_codes",
    "pathway_analysis_events",
    "pathway_analysis_paths",
    "pathway_analysis_stats",
    "concept_hierarchy",
    "achilles_result_concept_count",
]


def tables_to_drop(owns_results_schema: bool) -> list[str]:
    """
    Tables to drop before a DC run writes into `results_schema`.

    Legacy (trex) runs own a throwaway results schema, so everything is cleared.
    Every other run writes into a results schema Atlas also uses (a webapi
    dataset's live WebAPI "Results" daimon schema, or a data mart's): the
    cohort/ir_analysis/pathway/heracles/cc_results tables are Atlas artifacts
    that must survive, so only the tables DC itself produces are dropped (the
    achilles_* tables plus concept_hierarchy).
    """
    if owns_results_schema:
        return list(RESULTS_SCHEMA_TABLES)
    return [
        table
        for table in RESULTS_SCHEMA_TABLES
        if table.startswith("achilles_") or table == "concept_hierarchy"
    ]


def assert_cache_catalog(dbdao, cache_id: str) -> None:
    """
    Fail unless a fresh trex connection is on the `cache_id` catalog.

    The trex connection issues `USE <cache_id>` per connection and only prints a
    failure, carrying on in trex's default catalog. Checked on one connection,
    because `USE` is per session; `current_database()` is read rather than
    trusting that a `USE` which returned OK took effect.
    """
    with dbdao._get_connection() as con:
        with con.cursor() as cur:
            cur.execute("SELECT current_database()")
            current = cur.fetchone()[0]
    if current != cache_id:
        raise RuntimeError(
            f"Data characterization stopped: the trex connection is on catalog "
            f"'{current}', not the dataset's cache '{cache_id}'. Results would be "
            "written to the wrong catalog."
        )


def webapi_cache_source_key(
    use_trex_connection: bool,
    dataset_id: str | None,
    webapi_source_key: str | None = None,
) -> str | None:
    """
    The WebAPI source whose cached reports this run invalidates, or None.

    WebAPI caches every CDM results report (dashboard, person, data density, ...)
    per source in `webapi.achilles_cache`, with no expiry, so reports computed
    before a DC run keep being served afterwards - an empty dashboard stays empty
    even though the achilles tables now hold data.

    jobplugins names the source for every webapi dataset, and that wins: such a run
    writes into the results schema its WebAPI source reads whichever connection it
    used, so a trex run left Atlas on the old reports too. Without it (a run started
    by an older jobplugins), only a source-connection run is known to have rewritten
    a source's achilles tables, and the dataset id is the source key.
    """
    if webapi_source_key:
        return webapi_source_key
    if use_trex_connection or not dataset_id:
        return None
    return dataset_id


def cdmresults_clear_cache_path(source_key: str) -> str:
    """
    WebAPI endpoint that drops the cached CDM results reports for one source.
    """
    return f"cdmresults/{source_key}/clearCache"
