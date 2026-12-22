from typing import Set, List
from re import match as regex_match

# Base tables in CDM Schema and the timestamp and person_id columns to filter on.
# Vocabulary tables are deliberately absent: they are not patient data.
# A table with a "timestamp_end_column" is a period table (observation or payer
# period, era): the date filter keeps the periods that cover the day, not only
# those that start on it. Visits and episodes are events that start on a day.
# The same columns are listed in plugins/functions/_shared/webapi-datamart-config.ts
# (SNAPSHOT_FILTER_COLUMNS); tests/test_filter_columns_required.py keeps the two equal.
CDM_COLUMN_FILTER_MAP = {
    "cohort": {"timestamp_column": "cohort_start_date"},
    "cohort_attribute": {"timestamp_column": "cohort_start_date"},
    "cohort_definition": {"timestamp_column": "cohort_initiation_date"},
    "condition_era": {
        "timestamp_column": "condition_era_start_date",
        "timestamp_end_column": "condition_era_end_date",
        "person_id_column": "person_id",
    },
    "condition_occurrence": {
        "timestamp_column": "condition_start_datetime",
        "person_id_column": "person_id",
    },
    "death": {"timestamp_column": "death_date", "person_id_column": "person_id"},
    "device_exposure": {
        "timestamp_column": "device_exposure_start_datetime",
        "person_id_column": "person_id",
    },
    "dose_era": {
        "timestamp_column": "dose_era_start_date",
        "timestamp_end_column": "dose_era_end_date",
        "person_id_column": "person_id",
    },
    "drug_era": {
        "timestamp_column": "drug_era_start_date",
        "timestamp_end_column": "drug_era_end_date",
        "person_id_column": "person_id",
    },
    "drug_exposure": {
        "timestamp_column": "drug_exposure_start_datetime",
        "person_id_column": "person_id",
    },
    "episode": {
        "timestamp_column": "episode_start_date",
        "person_id_column": "person_id",
    },
    "measurement": {
        "timestamp_column": "measurement_date",
        "person_id_column": "person_id",
    },
    "note": {"timestamp_column": "note_date", "person_id_column": "person_id"},
    "observation": {
        "timestamp_column": "observation_date",
        "person_id_column": "person_id",
    },
    "observation_period": {
        "timestamp_column": "observation_period_start_date",
        "timestamp_end_column": "observation_period_end_date",
        "person_id_column": "person_id",
    },
    "payer_plan_period": {
        "timestamp_column": "payer_plan_period_start_date",
        "timestamp_end_column": "payer_plan_period_end_date",
        "person_id_column": "person_id",
    },
    "person": {"person_id_column": "person_id"},
    "procedure_occurrence": {
        "timestamp_column": "procedure_datetime",
        "person_id_column": "person_id",
    },
    "specimen": {"timestamp_column": "specimen_date", "person_id_column": "person_id"},
    "visit_detail": {
        "timestamp_column": "visit_detail_start_date",
        "person_id_column": "person_id",
    },
    "visit_occurrence": {
        "timestamp_column": "visit_start_date",
        "person_id_column": "person_id",
    },
}

def check_filter_columns_listed(
    table_filter: dict | None, has_patient_filter: bool, has_timestamp_filter: bool
) -> None:
    """Raise ValueError when a listed table leaves out a column a filter needs.

    The table filter must include the columns the cohort and date filters use:
    the person id when a cohort is set, and the start (and, for period tables,
    end) date column when a date is set. Tables with no column list, or with no
    mapped filter column, are not checked. The message never repeats the date.
    """
    if not table_filter or not (has_patient_filter or has_timestamp_filter):
        return
    problems = []
    for table, columns in table_filter.items():
        if not columns or columns == ["*"]:
            continue
        mapped = CDM_COLUMN_FILTER_MAP.get(table, {})
        listed = {c.lower() for c in columns}
        needed = []
        if has_patient_filter and mapped.get("person_id_column"):
            needed.append(mapped["person_id_column"])
        if has_timestamp_filter:
            needed += [mapped[k] for k in ("timestamp_column", "timestamp_end_column") if mapped.get(k)]
        missing = [c for c in needed if c.lower() not in listed]
        if missing:
            problems.append(f"{table}: {', '.join(missing)}")
    if problems:
        raise ValueError(
            "The table filter must include the columns the cohort and date filters use. Missing: "
            + "; ".join(problems)
        )


CHUNK_COLUMN_INFO_MAP = {
    # Results schema (Achilles / Heracles). These tables have no primary key, so
    # without an entry a large one has nothing to chunk on -- on BigQuery at
    # all, on Postgres until plan_table falls back to pg_stats. analysis_id is
    # skewed (a few analyses hold most rows); plan_table detects that and tries
    # another column, keeping this one only if nothing better exists.
    "achilles_result_concept_count": {"column_name": "concept_id"},
    "achilles_results": {"column_name": "analysis_id"},
    "achilles_results_dist": {"column_name": "analysis_id"},
    "heracles_results": {"column_name": "analysis_id"},
    "heracles_results_dist": {"column_name": "analysis_id"},
    "care_site": {
        "column_name": "care_site_id"
    },
    "cohort": {"column_name": "cohort_definition_id"},
    "cohort_attribute": {"column_name": "cohort_definition_id"},
    "cohort_definition": {"column_name": "cohort_definition_id"},
    "concept": {"column_name": "concept_id"},
    "concept_ancestor": {"column_name": "ancestor_concept_id"},
    "concept_class": {"column_name": "concept_class_id"},
    "concept_hierarchy": {"column_name": "concept_id"},
    "concept_recommended": {"column_name": "concept_id_1"},
    "concept_relationship": {"column_name": "concept_id_1"},
    "concept_synonym": {"column_name": "concept_id"},
    "condition_era": {"column_name": "condition_era_id"},
    "condition_occurrence": {"column_name": "condition_occurrence_id"},
    "cost": {"column_name": "cost_id"},
    "death": {"column_name": "person_id"},
    "device_exposure": {"column_name": "device_exposure_id"},
    "domain": {"column_name": "domain_id"},
    "dose_era": {"column_name": "dose_era_id"},
    "drug_era": {"column_name": "drug_era_id"},
    "drug_exposure": {"column_name": "drug_exposure_id"},
    "drug_strength": {"column_name": "drug_concept_id"},
    "episode": {"column_name": "episode_id"},
    "episode_event": {"column_name": "episode_id"},
    # Not domain_concept_id_1: it holds the domain of the first fact, so it has
    # only a handful of distinct values and a large table cannot be chunked on
    # it (issue 3576). fact_id_1 is NOT NULL and spreads across the table.
    "fact_relationship": {"column_name": "fact_id_1"},
    "location": {"column_name": "location_id"},
    "measurement": {"column_name": "measurement_id"},
    "metadata": {"column_name": "metadata_id"},
    "note": {"column_name": "note_id"},
    "note_nlp": {"column_name": "note_nlp_id"},
    "observation": {"column_name": "observation_id"},
    "observation_period": {"column_name": "observation_period_id"},
    "payer_plan_period": {"column_name": "payer_plan_period_id"},
    "person": {"column_name": "person_id"},
    "procedure_occurrence": {"column_name": "procedure_occurrence_id"},
    "provider": {"column_name": "provider_id"},
    "relationship": {"column_name": "relationship_id"},
    "source_to_concept_map": {"column_name": "source_concept_id"},
    "specimen": {"column_name": "specimen_id"},
    "visit_detail": {"column_name": "visit_detail_id"},
    "visit_occurrence": {"column_name": "visit_occurrence_id"},
    "vocabulary": {"column_name": "vocabulary_id"}
}

# Columns to use for chunking tables
CHUNK_COLUMN_MAP = {
    table: info.get("column_name")
    for table, info in CHUNK_COLUMN_INFO_MAP.items()
        if info.get("column_name")
}

TABLES_TO_EXCLUDE = [
    r"\b\w+(\.\w+)*_history\b",
    # Schema-migration tracking table (Liquibase's, and data_management_plugin's sql_migration)
    r"^databasechangelog$",
    r"^DATABASECHANGELOG$",
    # Postgres system tables
    r"^pg_.*",
]

TABLES_TO_EXCLUDE_REGEX = "(?i)(" + "|".join(TABLES_TO_EXCLUDE) + ")"


def filter_tables(table_list: List[str]) -> Set[str]:
    """
    Returns a set of table names from table_list that do not match any exclusion patterns.

    Args:
        table_list (List[str]): List of table names to consider for copying.

    Returns:
        Set[str]: Set of table names to copy.
    """

    return {
        table
        for table in sorted(table_list)
        if not regex_match(TABLES_TO_EXCLUDE_REGEX, table)
    }


COLUMNS_TO_EXCLUDE = ""


COLUMNS_TO_EXCLUDE_REGEX = ""


def filter_columns(column_list: List[str]) -> Set[str]:
    """
    Returns a set of column names from column_list that do not match any exclusion patterns.

    Args:
        column_list (List[str]): List of column names to consider for copying.

    Returns:
        Set[str]: Set of column names to copy.
    """

    return {
        column
        for column in sorted(column_list)
        if not regex_match(COLUMNS_TO_EXCLUDE_REGEX, column)
    }
