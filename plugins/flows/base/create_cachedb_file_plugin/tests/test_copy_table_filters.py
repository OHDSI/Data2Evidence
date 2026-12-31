"""copy_table applies the cohort and date filters to tables copied in one statement.

copy.py imports prefect and cannot be imported here, so ``copy_table`` and
``create_select_query`` are compiled out of the source with every collaborator
faked. What is asserted is the CREATE TABLE ... AS SELECT the copier sends.
"""

import ast
import dataclasses
import logging
from types import SimpleNamespace

import pytest

from create_cachedb_file_plugin.chunk_utils import find_column_case_insensitive, period_overlap_predicate
from create_cachedb_file_plugin.filter import CDM_COLUMN_FILTER_MAP
from create_cachedb_file_plugin.page_chunks import build_page_chunk_select
from create_cachedb_file_plugin.planner_types import ChunkStrategy
from create_cachedb_file_plugin.types import CopyParameters, QueryColumns

from .copy_source import COPY_SOURCE_PATH, function_node


class _Stage:
    def __init__(self, *args, **kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class _ReadConn:
    def __init__(self, columns):
        self.columns = columns
        self.tenant_configs = SimpleNamespace(dialect="duckdb")

    def get_columns(self, schema, table):
        return self.columns


class _Adapter:
    """Like the base source adapter: no timezone-aware columns unless told otherwise."""

    def __init__(self, utc_columns=()):
        self._utc_columns = utc_columns

    def timezone_columns(self, schema, table):
        return self._utc_columns


def _namespace(statements):
    """The copier's functions, compiled out of copy.py with their collaborators faked."""
    namespace = {
        "Any": object,
        "dataclasses": dataclasses,
        "CopyParameters": CopyParameters,
        "QueryColumns": QueryColumns,
        "CDM_COLUMN_FILTER_MAP": CDM_COLUMN_FILTER_MAP,
        "ChunkStrategy": ChunkStrategy,
        "find_column_case_insensitive": find_column_case_insensitive,
        "period_overlap_predicate": period_overlap_predicate,
        "build_source_adapter": lambda conn: _Adapter(),
        "build_chunk_config": lambda dialect, params: SimpleNamespace(dry_run=False),
        "SupportedDatabaseDialects": SimpleNamespace(POSTGRES=SimpleNamespace(value="postgres")),
        "describe_plan": lambda *args: "plan",
        "mark_in_progress": lambda *args: None,
        "record_chunk_progress": lambda *args: None,
        "stage": _Stage,
        "StageName": SimpleNamespace(COPY_SINGLE="copy_single"),
        "execute_statement": lambda conn, sql: statements.append(sql),
    }
    for name in ("build_query_columns", "create_select_query", "copy_table"):
        module = ast.Module(body=[function_node(COPY_SOURCE_PATH, name)], type_ignores=[])
        # The task decorators are not needed to call the function.
        module.body[0].decorator_list = []
        exec(compile(ast.fix_missing_locations(module), str(COPY_SOURCE_PATH), "exec"), namespace)
    return namespace


def _params(patient_filter=None, timestamp_filter=None):
    return CopyParameters(
        source_database="src", target_database="tgt", source_schema="cdm", target_schema="out",
        vocab_schema=None, patient_filter=patient_filter, table_filter=None,
        timestamp_filter=timestamp_filter, fts_tables=[], limit_statement="", chunk_size=None,
    )


def _run_copy_table(
    strategy, query_columns, catalog_columns, patient_filter=None, timestamp_filter=None, **extra_names
):
    """Run the real copy_table and return the statements it executed."""
    statements = []
    plan = SimpleNamespace(strategy=strategy, plan_id="plan", predicates=("1=1",))
    namespace = _namespace(statements)
    namespace["plan_table"] = lambda *args, **kwargs: (SimpleNamespace(row_count=3), plan)
    namespace.update(extra_names)
    params = _params(patient_filter, timestamp_filter)
    namespace["copy_table"](
        None, _ReadConn(catalog_columns), params, query_columns, "cdm", logging.getLogger("test")
    )
    return statements


def _single_statement_sql(table, columns_to_copy, catalog_columns, **filters):
    # Built the way create_schema_tables builds it, so the filter columns are resolved there.
    query_columns = _namespace([])["build_query_columns"](table, columns_to_copy)
    statements = _run_copy_table(ChunkStrategy.SINGLE_STATEMENT, query_columns, catalog_columns, **filters)
    return next(s for s in statements if s.startswith("CREATE TABLE"))


def test_copy_hands_the_timezone_aware_columns_of_the_source_to_the_select():
    query_columns = _namespace([])["build_query_columns"]("measurement", ["*"])
    namespace_hook = {}

    def capture(*args, **kwargs):
        namespace_hook["columns"] = [a for a in (*args, *kwargs.values()) if isinstance(a, QueryColumns)]
        return "SELECT 1"

    _run_copy_table(
        ChunkStrategy.SINGLE_STATEMENT, query_columns, ["measurement_id"],
        build_source_adapter=lambda conn: _Adapter(("created_at",)),
        create_select_query=capture,
    )
    assert [c.utc_timestamp_columns for c in namespace_hook["columns"]] == [("created_at",)]


def test_whole_table_copy_in_one_statement_keeps_only_the_cohort_patients():
    sql = _single_statement_sql(
        "person", ["*"], ["person_id", "gender_concept_id"], patient_filter=[1, 2, 3]
    )
    assert "person_id IN (1, 2, 3)" in sql


def test_whole_table_copy_in_one_statement_keeps_only_the_filtered_date():
    sql = _single_statement_sql(
        "measurement", ["*"],
        ["measurement_id", "person_id", "measurement_date"],
        timestamp_filter="2020-01-01",
    )
    assert (
        "measurement_date >= '2020-01-01' AND measurement_date < '2020-01-02'" in sql
    )


def test_a_date_filter_with_a_time_still_means_that_whole_day_in_one_statement():
    sql = _single_statement_sql(
        "condition_occurrence", ["*"],
        ["condition_occurrence_id", "person_id", "condition_start_datetime"],
        timestamp_filter="2008-12-31 23:59:59",
    )
    assert (
        "condition_start_datetime >= '2008-12-31' AND condition_start_datetime < '2009-01-01'" in sql
    )
    assert "23:59:59" not in sql


def test_chunked_copy_matches_the_whole_day_of_the_date_filter():
    namespace = _namespace([])
    query_columns = namespace["build_query_columns"](
        "drug_exposure", ["drug_exposure_id", "person_id", "drug_exposure_start_datetime"]
    )
    chunk_select = namespace["create_select_query"](
        _params(timestamp_filter="2020-02-28T23:59:59"), query_columns, "cdm", "drug_exposure_id < 100"
    )
    assert (
        "drug_exposure_start_datetime >= '2020-02-28' AND drug_exposure_start_datetime < '2020-02-29'"
        in chunk_select
    )


def test_a_date_filter_never_filters_the_vocabulary_in_one_statement():
    for table, columns in {
        "concept": ["concept_id", "valid_start_date"],
        "concept_relationship": ["concept_id_1", "valid_start_date"],
        "drug_strength": ["drug_concept_id", "valid_start_date"],
    }.items():
        sql = _single_statement_sql(
            table, ["*"], columns, patient_filter=[1], timestamp_filter="2020-01-01"
        )
        assert "WHERE" not in sql


def test_whole_table_copy_matches_filter_columns_in_any_case():
    sql = _single_statement_sql("person", ["*"], ["PERSON_ID", "GENDER_CONCEPT_ID"], patient_filter=[7])
    assert "PERSON_ID IN (7)" in sql


def test_explicit_column_list_in_another_case_still_applies_the_cohort_filter():
    sql = _single_statement_sql("person", ["PERSON_ID", "gender_concept_id"], [], patient_filter=[7])
    assert "PERSON_ID IN (7)" in sql


def test_explicit_column_list_without_the_filter_column_copies_unfiltered():
    sql = _single_statement_sql("person", ["gender_concept_id"], [], patient_filter=[7])
    assert "IN (" not in sql


def test_chunked_copy_with_an_upper_case_column_list_still_applies_the_cohort_filter():
    namespace = _namespace([])
    query_columns = namespace["build_query_columns"]("person", ["PERSON_ID", "GENDER_CONCEPT_ID"])
    chunk_select = namespace["create_select_query"](
        _params(patient_filter=[7]), query_columns, "cdm", "person_id < 100"
    )
    assert "PERSON_ID IN (7)" in chunk_select


_PERIOD_DAY_SQL = (
    "observation_period_start_date < '2020-01-02' AND observation_period_end_date >= '2020-01-01'"
)
_PERIOD_COLUMNS = [
    "observation_period_id", "person_id", "observation_period_start_date", "observation_period_end_date",
]


def test_whole_table_copy_keeps_the_observation_periods_that_cover_the_day():
    sql = _single_statement_sql(
        "observation_period", ["*"], _PERIOD_COLUMNS, timestamp_filter="2020-01-01"
    )
    assert _PERIOD_DAY_SQL in sql


def test_chunked_copy_keeps_the_observation_periods_that_cover_the_day():
    namespace = _namespace([])
    query_columns = namespace["build_query_columns"]("observation_period", _PERIOD_COLUMNS)
    chunk_select = namespace["create_select_query"](
        _params(timestamp_filter="2020-01-01T10:00:00"), query_columns, "cdm", "observation_period_id < 100"
    )
    assert _PERIOD_DAY_SQL in chunk_select


def test_whole_table_copy_matches_the_period_end_column_in_any_case():
    sql = _single_statement_sql(
        "observation_period", ["*"], [c.upper() for c in _PERIOD_COLUMNS], timestamp_filter="2020-01-01"
    )
    assert "OBSERVATION_PERIOD_START_DATE < '2020-01-02'" in sql
    assert "OBSERVATION_PERIOD_END_DATE >= '2020-01-01'" in sql


def test_an_event_table_still_keeps_only_the_events_of_the_day():
    sql = _single_statement_sql(
        "visit_occurrence", ["*"],
        ["visit_occurrence_id", "person_id", "visit_start_date", "visit_end_date"],
        timestamp_filter="2020-01-01",
    )
    assert "visit_start_date >= '2020-01-01' AND visit_start_date < '2020-01-02'" in sql
    assert "visit_end_date" not in sql.split("WHERE")[1]


def test_page_range_copy_of_a_period_table_hands_the_end_column_to_each_chunk_in_catalog_case():
    captured = []
    plan = SimpleNamespace(
        strategy=ChunkStrategy.PAGE_RANGE, plan_id="plan", predicates=("p0",), page_bounds=[(0, None)]
    )
    namespace = _namespace([])
    namespace.update(
        plan_table=lambda *args, **kwargs: (SimpleNamespace(row_count=3), plan),
        read_checkpoint=lambda *args: None,
        reset_table=lambda *args: None,
        create_empty_target_table_if_absent=lambda *args: None,
        StageName=SimpleNamespace(COPY_SINGLE="copy_single", COPY_CHUNKS="copy_chunks"),
        copy_page_chunk=lambda write_conn, params, query_columns, *rest: captured.append(query_columns),
    )
    query_columns = namespace["build_query_columns"](
        "drug_era", ["drug_era_id", "person_id", "drug_era_start_date", "drug_era_end_date"]
    )
    catalog = ["DRUG_ERA_ID", "PERSON_ID", "DRUG_ERA_START_DATE", "DRUG_ERA_END_DATE"]
    namespace["copy_table"](
        None, _ReadConn(catalog), _params(timestamp_filter="2020-01-01"), query_columns, "cdm",
        logging.getLogger("test"),
    )
    [chunk_columns] = captured
    assert chunk_columns.timestamp_end_col == "DRUG_ERA_END_DATE"
    assert chunk_columns.timestamp_filter_col == "DRUG_ERA_START_DATE"


def test_a_page_chunk_selects_with_the_end_column_of_a_period_table():
    inserts = []
    namespace = {
        "Any": object,
        "CopyParameters": CopyParameters,
        "QueryColumns": QueryColumns,
        "ChunkPlan": object,
        "time": SimpleNamespace(perf_counter=lambda: 0.0),
        "get_run_logger": lambda: logging.getLogger("test"),
        "build_page_chunk_select": build_page_chunk_select,
        "build_page_chunk_insert": lambda *args: inserts.append(args[3]) or "INSERT",
        "run_page_chunk": lambda *args: 3,
    }
    module = ast.Module(body=[function_node(COPY_SOURCE_PATH, "copy_page_chunk")], type_ignores=[])
    module.body[0].decorator_list = []
    exec(compile(ast.fix_missing_locations(module), str(COPY_SOURCE_PATH), "exec"), namespace)
    query_columns = QueryColumns(
        table="drug_era",
        columns_to_copy=["DRUG_ERA_ID", "DRUG_ERA_START_DATE", "DRUG_ERA_END_DATE"],
        patient_filter_col=None,
        timestamp_filter_col="DRUG_ERA_START_DATE",
        timestamp_end_col="DRUG_ERA_END_DATE",
    )
    plan = SimpleNamespace(page_bounds=[(0, None)], estimated_rows_per_chunk=3)
    namespace["copy_page_chunk"](None, _params(timestamp_filter="2020-01-01"), query_columns, "cdm", plan, 0)
    assert "\"DRUG_ERA_END_DATE\" >= '2020-01-01'" in inserts[0]


def _star_run(table, catalog_columns, strategy=ChunkStrategy.SINGLE_STATEMENT, **filters):
    query_columns = _namespace([])["build_query_columns"](table, ["*"])
    return _run_copy_table(strategy, query_columns, catalog_columns, **filters)


def test_a_whole_table_copy_with_a_date_filter_raises_when_the_catalog_lacks_the_date_column():
    with pytest.raises(ValueError, match="condition_occurrence.*condition_start_datetime") as info:
        _star_run(
            "condition_occurrence", ["condition_occurrence_id", "person_id"],
            timestamp_filter="2020-01-01",
        )
    assert "2020" not in str(info.value)


def test_a_whole_table_copy_with_a_cohort_raises_when_the_catalog_lacks_person_id():
    with pytest.raises(ValueError, match="measurement.*person_id"):
        _star_run("measurement", ["measurement_id"], patient_filter=[1])


def test_a_period_table_whose_catalog_lacks_the_end_column_raises_under_a_date_filter():
    with pytest.raises(ValueError, match="observation_period_end_date"):
        _star_run(
            "observation_period",
            ["observation_period_id", "person_id", "observation_period_start_date"],
            timestamp_filter="2020-01-01",
        )


def test_a_chunked_copy_raises_when_the_catalog_lacks_the_date_column():
    query_columns = _namespace([])["build_query_columns"](
        "condition_occurrence", ["condition_occurrence_id", "condition_start_datetime"]
    )
    with pytest.raises(ValueError, match="condition_start_datetime"):
        _run_copy_table(
            ChunkStrategy.PAGE_RANGE, query_columns, ["condition_occurrence_id"],
            timestamp_filter="2020-01-01",
        )


class _ReachedChunkCopy(Exception):
    pass


def _reach_chunk_copy(*args):
    raise _ReachedChunkCopy


def test_a_chunked_copy_matches_the_catalog_columns_in_any_letter_case():
    query_columns = _namespace([])["build_query_columns"](
        "condition_occurrence", ["condition_occurrence_id", "condition_start_datetime"]
    )
    # Passing the column check means the copy goes on to read its checkpoint.
    with pytest.raises(_ReachedChunkCopy):
        _run_copy_table(
            ChunkStrategy.PAGE_RANGE, query_columns,
            ["CONDITION_OCCURRENCE_ID", "PERSON_ID", "CONDITION_START_DATETIME"],
            timestamp_filter="2020-01-01", read_checkpoint=_reach_chunk_copy,
        )


def test_a_whole_table_copy_without_a_filter_does_not_raise_when_the_catalog_lacks_columns():
    statements = _star_run("condition_occurrence", ["condition_occurrence_id"])
    assert any(s.startswith("CREATE TABLE") for s in statements)


def test_a_whole_table_copy_matches_an_upper_case_catalog_under_every_filter():
    _star_run(
        "observation_period",
        [c.upper() for c in _PERIOD_COLUMNS],
        patient_filter=[1], timestamp_filter="2020-01-01",
    )


def test_a_table_with_no_filter_columns_is_copied_under_a_filter_with_any_catalog():
    _star_run("care_site", ["care_site_id"], patient_filter=[1], timestamp_filter="2020-01-01")
