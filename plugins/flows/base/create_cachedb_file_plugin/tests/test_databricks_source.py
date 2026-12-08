"""Databricks source statistics (#3142), without Trex or Databricks.

The adapter reaches Databricks only through ``read_conn.query_source`` (Trex's
``databricks_query``) and ``read_conn.get_column_types`` (the attached
catalog's information_schema), so a stub ``read_conn`` drives the real
``collect`` orchestration.
"""

import logging

import pytest

from create_cachedb_file_plugin.errors import PlannerError
from create_cachedb_file_plugin.planner_types import ChunkConfig, ChunkStrategy, ColumnKind
from create_cachedb_file_plugin.source_stats import (
    DatabricksSourceAdapter,
    dbx_boundaries_sql,
    dbx_exact_count_sql,
    dbx_null_count_sql,
    pick_dbx_candidate,
    plan_table,
)

LOGGER = logging.getLogger(__name__)
CONFIG = ChunkConfig(target_chunk_rows=5_000_000, small_table_threshold=500_000)
COLUMNS = [
    ("measurement_id", "BIGINT", False),
    ("person_id", "BIGINT", False),
    ("measurement_datetime", "TIMESTAMP WITH TIME ZONE", True),
    ("value_source_value", "VARCHAR", True),
]


class StubReadConn:
    """Answers like DatabricksDao: canned rows per statement kind."""

    source_catalog = "workspace"

    def __init__(self, row_count, columns=COLUMNS, nulls=0, bounds=None):
        self.row_count = row_count
        self.columns = list(columns)
        self.nulls = nulls
        self.bounds = bounds if bounds is not None else list(range(0, 41))
        self.statements = []

    def query_source(self, statement):
        self.statements.append(statement)
        if "percentile_approx" in statement:
            return [(b,) for b in reversed(self.bounds)]  # unordered on purpose
        if "IS NULL" in statement:
            return [(self.nulls,)]
        return [(self.row_count,)]

    def get_column_types(self, schema, table):
        return self.columns


def test_count_sql_uses_backtick_three_part_names():
    assert dbx_exact_count_sql("workspace", "cdm", "person") == (
        "SELECT count(*) AS row_count FROM `workspace`.`cdm`.`person`"
    )


def test_null_count_sql_filters_on_the_column():
    assert dbx_null_count_sql("workspace", "cdm", "person", "person_id").endswith(
        "WHERE `person_id` IS NULL"
    )


def test_boundaries_sql_asks_for_chunk_count_plus_one_cuts():
    sql = dbx_boundaries_sql("workspace", "cdm", "measurement", "measurement_id", 4)
    assert "array(0.000000, 0.250000, 0.500000, 0.750000, 1.000000)" in sql
    assert sql.startswith("SELECT explode(percentile_approx(`measurement_id`")


@pytest.mark.parametrize("bad", ["cdm`; DROP", "a.b", "", "1abc"])
def test_identifiers_that_are_not_plain_are_refused(bad):
    with pytest.raises(PlannerError):
        dbx_exact_count_sql("workspace", bad, "person")


def test_the_mapped_id_is_picked_case_insensitively():
    candidate = pick_dbx_candidate([("MEASUREMENT_ID", "BIGINT", False)], "measurement_id")
    assert candidate.name == "MEASUREMENT_ID"
    assert candidate.kind is ColumnKind.MAPPED_ID
    assert candidate.nullable is False


def test_an_unorderable_or_filtered_out_mapped_id_is_not_picked():
    assert pick_dbx_candidate([("measurement_id", "VARCHAR", False)], "measurement_id") is None
    assert pick_dbx_candidate(COLUMNS, "measurement_id", allowed_columns=["person_id"]) is None
    assert pick_dbx_candidate(COLUMNS, None) is None


def test_a_small_table_is_counted_once_and_copied_in_one_statement():
    conn = StubReadConn(row_count=1_000)
    stats, plan = plan_table(DatabricksSourceAdapter(conn), "databricks", "cdm", "measurement", CONFIG, LOGGER)
    assert stats.row_count == 1_000 and stats.row_count_is_exact
    assert plan.strategy is ChunkStrategy.SINGLE_STATEMENT
    assert len(conn.statements) == 1


def test_a_large_table_is_chunked_on_the_mapped_id_with_sorted_bounds():
    conn = StubReadConn(row_count=20_000_000, bounds=list(range(0, 20_000_001, 500_000)))
    stats, plan = plan_table(DatabricksSourceAdapter(conn), "databricks", "cdm", "measurement", CONFIG, LOGGER)
    assert stats.column.name == "measurement_id"
    assert list(stats.boundaries) == sorted(stats.boundaries)
    assert plan.strategy is not ChunkStrategy.SINGLE_STATEMENT
    assert not any("IS NULL" in s for s in conn.statements)  # NOT NULL column: no null scan
