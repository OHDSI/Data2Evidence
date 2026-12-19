"""Every OMOP CDM table with a person_id column must be filterable by cohort."""

import re
from pathlib import Path

from create_cachedb_file_plugin.filter import CDM_COLUMN_FILTER_MAP

# The OMOP CDM 5.4 table definitions for Postgres. Data marts refuse HANA
# parents, so this is the DDL that matters.
CDM_DDL = (
    Path(__file__).resolve().parents[3]
    / "data_management"
    / "data_management_plugin"
    / "db"
    / "migrations"
    / "postgres"
    / "changesets"
    / "omop5-4"
    / "V1.0.0.1.2__create_omop_tables_in_lowercase.sql"
)


def _table_columns() -> dict:
    ddl = CDM_DDL.read_text()
    tables = {}
    for m in re.finditer(r"CREATE\s+TABLE\s+(\S+)\s*\((.*?)\);", ddl, re.S | re.I):
        tables[m.group(1).split(".")[-1].lower()] = {
            line.strip().split()[0].lower()
            for line in m.group(2).split("\n")
            if line.strip() and not line.strip().startswith("--")
        }
    return tables


def _tables_with_person_id() -> set:
    return {t for t, cols in _table_columns().items() if "person_id" in cols}


def test_ddl_parse_finds_the_person_tables():
    tables = _tables_with_person_id()
    assert {"person", "measurement", "visit_detail", "episode"} <= tables


def test_every_cdm_table_with_person_id_filters_on_person_id():
    missing = {
        t
        for t in _tables_with_person_id()
        if CDM_COLUMN_FILTER_MAP.get(t, {}).get("person_id_column") != "person_id"
    }
    assert not missing, f"no person_id filter column for: {sorted(missing)}"


def test_cost_has_no_person_filter_column():
    # cost has no person_id column; paid_by_patient is a money amount.
    assert "person_id_column" not in CDM_COLUMN_FILTER_MAP.get("cost", {})


def test_every_mapped_column_exists_in_the_ddl():
    # A misspelt column would otherwise be silently treated as "no filter".
    tables = _table_columns()
    problems = []
    for table, entry in CDM_COLUMN_FILTER_MAP.items():
        if table not in tables:
            problems.append(f"{table}: table not in the DDL")
            continue
        for key in ("person_id_column", "timestamp_column", "timestamp_end_column"):
            column = entry.get(key)
            if column and column.lower() not in tables[table]:
                problems.append(f"{table}.{column} ({key}) not in the DDL")
    assert not problems, "; ".join(problems)


def test_no_vocabulary_table_is_filtered():
    # Vocabulary is not patient data, so neither a cohort nor a date filter may touch it.
    vocabulary = [
        "concept", "vocabulary", "domain", "concept_class", "concept_relationship",
        "relationship", "concept_synonym", "concept_ancestor", "source_to_concept_map",
        "drug_strength",
    ]
    filtered = {
        t: CDM_COLUMN_FILTER_MAP[t]
        for t in vocabulary
        if CDM_COLUMN_FILTER_MAP.get(t, {}).keys() & {"timestamp_column", "person_id_column"}
    }
    assert not filtered, f"vocabulary tables with a filter column: {filtered}"


def test_a_period_end_column_always_comes_with_a_start_column():
    problems = [
        table
        for table, entry in CDM_COLUMN_FILTER_MAP.items()
        if "timestamp_end_column" in entry and "timestamp_column" not in entry
    ]
    assert not problems, f"end column without a start column: {problems}"


def test_the_period_tables_are_the_observation_and_payer_periods_and_the_eras():
    periods = {t for t, e in CDM_COLUMN_FILTER_MAP.items() if "timestamp_end_column" in e}
    assert periods == {
        "observation_period", "payer_plan_period", "condition_era", "drug_era", "dose_era",
    }


def test_every_period_end_column_is_not_null_in_the_ddl():
    ddl = CDM_DDL.read_text()
    nullable = []
    for table, entry in CDM_COLUMN_FILTER_MAP.items():
        end = entry.get("timestamp_end_column")
        if not end:
            continue
        create = re.search(
            rf"CREATE\s+TABLE\s+\S*\b{table}\s*\((.*?)\);", ddl, re.S | re.I
        )
        assert create, f"{table}: table not in the DDL"
        line = next(
            (l for l in create.group(1).split("\n") if l.strip().lower().startswith(end.lower() + " ")),
            None,
        )
        assert line, f"{table}.{end} not in the DDL"
        if "NOT NULL" not in line.upper():
            nullable.append(f"{table}.{end}")
    assert not nullable, (
        f"nullable period end columns: {nullable}. The date filter drops rows whose end is NULL "
        "unless end_nullable is wired through period_overlap_predicate; wire it before mapping one."
    )
