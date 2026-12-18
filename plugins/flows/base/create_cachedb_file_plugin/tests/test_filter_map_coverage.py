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
        for key in ("person_id_column", "timestamp_column"):
            column = entry.get(key)
            if column and column.lower() not in tables[table]:
                problems.append(f"{table}.{column} ({key}) not in the DDL")
    assert not problems, "; ".join(problems)
