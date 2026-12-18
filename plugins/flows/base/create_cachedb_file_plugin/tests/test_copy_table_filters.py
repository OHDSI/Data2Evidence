"""copy_table applies the cohort and date filters to tables copied in one statement.

copy.py imports prefect and cannot be imported here, so ``copy_table`` and
``create_select_query`` are compiled out of the source with every collaborator
faked. What is asserted is the CREATE TABLE ... AS SELECT the copier sends.
"""

import ast
import logging
from types import SimpleNamespace

import pytest

from create_cachedb_file_plugin.chunk_utils import find_column_case_insensitive
from create_cachedb_file_plugin.filter import CDM_COLUMN_FILTER_MAP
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


def _namespace(statements):
    """The copier's functions, compiled out of copy.py with their collaborators faked."""
    namespace = {
        "Any": object,
        "CopyParameters": CopyParameters,
        "QueryColumns": QueryColumns,
        "CDM_COLUMN_FILTER_MAP": CDM_COLUMN_FILTER_MAP,
        "ChunkStrategy": ChunkStrategy,
        "find_column_case_insensitive": find_column_case_insensitive,
        "build_source_adapter": lambda conn: None,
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


def _run_copy_table(strategy, query_columns, catalog_columns, patient_filter=None, timestamp_filter=None):
    """Run the real copy_table and return the statements it executed."""
    statements = []
    plan = SimpleNamespace(strategy=strategy, plan_id="plan", predicates=("1=1",))
    namespace = _namespace(statements)
    namespace["plan_table"] = lambda *args, **kwargs: (SimpleNamespace(row_count=3), plan)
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


def test_whole_table_copy_in_one_statement_keeps_only_the_cohort_patients():
    sql = _single_statement_sql(
        "person", ["*"], ["person_id", "gender_concept_id"], patient_filter=[1, 2, 3]
    )
    assert "person_id IN (1, 2, 3)" in sql


def test_whole_table_copy_in_one_statement_keeps_only_the_filtered_date():
    sql = _single_statement_sql(
        "condition_era", ["*"],
        ["condition_era_id", "person_id", "condition_era_start_date"],
        timestamp_filter="2020-01-01",
    )
    assert "condition_era_start_date = '2020-01-01'" in sql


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
