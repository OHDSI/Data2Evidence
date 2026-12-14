"""Databricks source statistics (#3142), without Databricks.

The adapter sends every statement through ``_rows`` / ``_scalar`` (the read
connection's SQLAlchemy engine). A stub engine answers them, so the real
``collect`` orchestration runs.
"""

import logging

import pytest

from create_cachedb_file_plugin.planner_types import ChunkConfig, ChunkStrategy, ColumnKind
from create_cachedb_file_plugin.errors import PlannerError
from create_cachedb_file_plugin.source_stats import (
    DatabricksSourceAdapter,
    dbx_boundaries_sql,
    dbx_candidates_sql,
    dbx_exact_count_sql,
    dbx_null_count_sql,
    dbx_timezone_columns_sql,
    pick_dbx_candidate,
    plan_table,
)

LOGGER = logging.getLogger(__name__)
CONFIG = ChunkConfig(target_chunk_rows=5_000_000, small_table_threshold=500_000)
COLUMNS = [
    ("measurement_id", "BIGINT", False),
    ("person_id", "BIGINT", False),
    ("measurement_datetime", "TIMESTAMP", True),
    ("value_source_value", "STRING", True),
]


class StubReadConn:
    """The warehouse: canned rows per statement kind."""

    class tenant_configs:
        databaseName = "workspace"

    def __init__(self, row_count, columns=COLUMNS, nulls=0, bounds=None):
        self.row_count = row_count
        self.columns = list(columns)
        self.nulls = nulls
        self.bounds = bounds if bounds is not None else list(range(0, 41))
        self.statements = []
        self.params = []

    def answer(self, statement):
        self.statements.append(statement)
        if "information_schema.columns" in statement:
            return self.columns
        if "percentile_approx" in statement:
            return [(b,) for b in reversed(self.bounds)]  # unordered on purpose
        if "IS NULL" in statement:
            return [(self.nulls,)]
        return [(self.row_count,)]


class StubAdapter(DatabricksSourceAdapter):
    """The real adapter, with the engine round trip replaced by the stub."""

    def _rows(self, statement, params=None):
        self.read_conn.params.append(params)
        return list(self.read_conn.answer(statement))

    def _scalar(self, statement, params=None):
        rows = self._rows(statement, params)
        return rows[0][0] if rows else None







def test_the_mapped_id_is_picked_case_insensitively():
    candidate = pick_dbx_candidate([("MEASUREMENT_ID", "BIGINT", False)], "measurement_id")
    assert candidate.name == "MEASUREMENT_ID"
    assert candidate.kind is ColumnKind.MAPPED_ID
    assert candidate.nullable is False


@pytest.mark.parametrize("data_type", ["LONG", "BIGINT", "INT", "DECIMAL(10,0)", "TIMESTAMP_NTZ"])
def test_databricks_type_names_are_orderable(data_type):
    # information_schema reports BIGINT columns as LONG.
    assert pick_dbx_candidate([("concept_id_1", data_type, True)], "concept_id_1") is not None


def test_an_unorderable_or_filtered_out_mapped_id_is_not_picked():
    assert pick_dbx_candidate([("measurement_id", "VARCHAR", False)], "measurement_id") is None
    assert pick_dbx_candidate(COLUMNS, "measurement_id", allowed_columns=["person_id"]) is None
    assert pick_dbx_candidate(COLUMNS, None) is None


def test_a_small_table_is_counted_once_and_copied_in_one_statement():
    conn = StubReadConn(row_count=1_000)
    stats, plan = plan_table(StubAdapter(conn), "databricks", "cdm", "measurement", CONFIG, LOGGER)
    assert stats.row_count == 1_000 and stats.row_count_is_exact
    assert plan.strategy is ChunkStrategy.SINGLE_STATEMENT
    assert len([q for q in conn.statements if "count(*)" in q]) == 1


def test_a_large_table_is_chunked_on_the_mapped_id_with_sorted_bounds():
    conn = StubReadConn(row_count=20_000_000, bounds=list(range(0, 20_000_001, 500_000)))
    stats, plan = plan_table(StubAdapter(conn), "databricks", "cdm", "measurement", CONFIG, LOGGER)
    assert stats.column.name == "measurement_id"
    assert list(stats.boundaries) == sorted(stats.boundaries)
    assert plan.strategy is not ChunkStrategy.SINGLE_STATEMENT
    assert not any("IS NULL" in s for s in conn.statements)  # NOT NULL column: no null scan


# ---------------------------------------------------------------------------
# Unity Catalog names that are not plain identifiers
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("catalog", ["omop-prod", "2024_cdm"])
def test_unity_catalog_names_are_quoted_not_refused(catalog):
    assert dbx_exact_count_sql(catalog, "cdm", "person") == (
        f"SELECT count(*) AS row_count FROM `{catalog}`.`cdm`.`person`"
    )


def test_a_backtick_inside_a_name_is_doubled():
    sql = dbx_null_count_sql("omop", "c`dm", "person", "per`son_id")
    assert "`omop`.`c``dm`.`person`" in sql
    assert "WHERE `per``son_id` IS NULL" in sql
    assert "`per``son_id`" in dbx_boundaries_sql("omop", "cdm", "person", "per`son_id", 4)


@pytest.mark.parametrize("builder", [dbx_candidates_sql, dbx_timezone_columns_sql])
def test_information_schema_filters_are_bound_not_pasted(builder):
    sql, params = builder("omop-prod", "cdm'--", "person")
    assert sql.startswith("SELECT") and "FROM `omop-prod`.information_schema.columns" in sql
    assert "table_schema = :schema_name AND table_name = :table_name" in sql
    assert "cdm'--" not in sql
    assert params == {"schema_name": "cdm'--", "table_name": "person"}


@pytest.mark.parametrize("name", ["", None])
def test_an_empty_name_is_still_refused(name):
    with pytest.raises(PlannerError):
        dbx_exact_count_sql("omop", name, "person")


def test_a_hyphenated_catalog_plans_end_to_end():
    conn = StubReadConn(row_count=1_000)
    conn.tenant_configs = type("tc", (), {"databaseName": "omop-prod"})
    adapter = StubAdapter(conn)
    adapter.timezone_columns("cdm", "measurement")
    plan_table(adapter, "databricks", "cdm", "measurement", CONFIG, LOGGER)
    assert all("`omop-prod`" in s for s in conn.statements)
    assert {"schema_name": "cdm", "table_name": "measurement"} in conn.params


# ---------------------------------------------------------------------------
# Time-zone columns are copied as plain TIMESTAMP (UTC)
# ---------------------------------------------------------------------------


def test_the_adapter_reports_the_timezone_columns():
    class Conn(StubReadConn):
        def answer(self, statement):
            if "data_type = 'TIMESTAMP'" in statement:
                return [("visit_start_datetime",)]
            return super().answer(statement)

    assert StubAdapter(Conn(row_count=1)).timezone_columns("cdm", "visit_occurrence") == (
        "visit_start_datetime",
    )


def _create_select_query():
    # Loaded from source: copy.py imports prefect, which this virtualenv does not have.
    import ast
    from pathlib import Path

    path = Path(__file__).resolve().parent.parent / "copy.py"
    source = path.read_text()
    node = next(
        n for n in ast.parse(source).body
        if isinstance(n, ast.FunctionDef) and n.name == "create_select_query"
    )
    namespace = {"CopyParameters": object, "QueryColumns": object}
    exec(ast.get_source_segment(source, node), namespace)
    return namespace["create_select_query"]


@pytest.mark.parametrize("columns", [["*"], ["visit_occurrence_id", "visit_start_datetime"]])
def test_timezone_columns_land_in_the_cache_as_utc_timestamp(columns):
    import duckdb
    from types import SimpleNamespace

    from create_cachedb_file_plugin.types import QueryColumns

    con = duckdb.connect()
    con.execute("SET TimeZone = 'Asia/Singapore'")  # the result must not depend on it
    con.execute("ATTACH ':memory:' AS src; CREATE SCHEMA src.cdm")
    con.execute(
        "CREATE TABLE src.cdm.visit_occurrence AS SELECT 1 AS visit_occurrence_id, "
        "TIMESTAMPTZ '2020-03-24 10:00:00+00' AS visit_start_datetime"
    )
    params = SimpleNamespace(source_database="src", patient_filter=None, timestamp_filter=None)
    query_columns = QueryColumns(
        table="visit_occurrence", columns_to_copy=columns, patient_filter_col=None,
        timestamp_filter_col=None, utc_timestamp_columns=("visit_start_datetime",),
    )
    sql = _create_select_query()(params, query_columns, "cdm")
    con.execute(f"CREATE TABLE copied AS {sql}")
    assert con.execute(
        "SELECT data_type FROM information_schema.columns "
        "WHERE table_name = 'copied' AND column_name = 'visit_start_datetime'"
    ).fetchone()[0] == "TIMESTAMP"
    assert str(con.execute("SELECT visit_start_datetime FROM copied").fetchone()[0]) == "2020-03-24 10:00:00"


def test_without_timezone_columns_the_select_is_unchanged():
    from types import SimpleNamespace

    from create_cachedb_file_plugin.types import QueryColumns

    params = SimpleNamespace(source_database="src", patient_filter=None, timestamp_filter=None)
    query_columns = QueryColumns(
        table="person", columns_to_copy=["*"], patient_filter_col=None, timestamp_filter_col=None,
    )
    assert _create_select_query()(params, query_columns, "cdm") == 'SELECT * FROM "src"."cdm"."person"'
