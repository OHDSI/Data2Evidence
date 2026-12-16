"""Behavioural tests of copy.create_schema_tables, with prefect and friends stubbed.

Only the copy/index steps are replaced; the status tables, fresh-copy reset and
the WebAPI-table skip run for real against local DuckDB.
"""

import importlib
import logging
import sys
from types import SimpleNamespace
from unittest import mock

import duckdb
import pytest

from create_cachedb_file_plugin.types import CopyParameters

DB = "cachedb"
SCHEMA = "cdmresults"

_STUBBED = [
    "psycopg2", "prefect", "prefect.cache_policies", "prefect.variables",
    "prefect.blocks", "prefect.blocks.system", "prefect.context",
    "prefect.logging", "prefect.runtime", "prefect.tasks",
    "_shared_flow_utils", "_shared_flow_utils.types",
]


@pytest.fixture()
def copy_module():
    saved = {n: sys.modules.get(n) for n in _STUBBED}
    saved_pkg = {n: sys.modules.get(n) for n in list(sys.modules) if n.startswith("create_cachedb_file_plugin.") and n.split(".")[-1] in ("copy", "utils")}
    for n in _STUBBED:
        sys.modules[n] = mock.MagicMock()
    # A pass-through @task keeps the decorated functions callable.
    sys.modules["prefect"].task = lambda *a, **k: (lambda f: f)
    for n in saved_pkg:
        sys.modules.pop(n)
    try:
        yield importlib.import_module("create_cachedb_file_plugin.copy")
    finally:
        for n in ("copy", "utils"):
            sys.modules.pop(f"create_cachedb_file_plugin.{n}", None)
        for n, m in saved.items():
            if m is None:
                sys.modules.pop(n, None)
            else:
                sys.modules[n] = m
        for n, m in saved_pkg.items():
            sys.modules[n] = m


def _params(**kw):
    base = dict(
        source_database="src", target_database=DB, source_schema=SCHEMA,
        target_schema=SCHEMA, vocab_schema=None, patient_filter=None,
        table_filter=None, timestamp_filter=None, fts_tables=[],
        limit_statement="", chunk_size=None, fresh_copy=True,
    )
    base.update(kw)
    return CopyParameters(**base)


def _run(copy_module, params):
    conn = duckdb.connect()
    conn.execute(f"ATTACH ':memory:' AS {DB}")
    conn.execute(f'CREATE SCHEMA "{DB}"."{SCHEMA}"')
    conn.execute(f'CREATE TABLE "{DB}"."{SCHEMA}"."cohort" (cohort_definition_id BIGINT)')
    conn.execute(f'INSERT INTO "{DB}"."{SCHEMA}"."cohort" VALUES (1001)')
    # Interrupted copy: checkpointed IN_PROGRESS, not COMPLETE.
    from create_cachedb_file_plugin.checkpoint import ensure_status_tables, mark_in_progress
    log = logging.getLogger("t")
    ensure_status_tables(conn, DB, SCHEMA, log)
    mark_in_progress(conn, DB, SCHEMA, "cohort", "plan-a", 4, 100)

    read_conn = SimpleNamespace(
        get_table_names=lambda schema: ["cohort", "person"],
        tenant_configs=SimpleNamespace(dialect="postgres"),
    )
    copied = []
    copy_module.prefect_flow_run = SimpleNamespace(id="run-1")
    with mock.patch.object(copy_module, "copy_table_task", lambda w, r, p, q, s: copied.append(q.table)), \
         mock.patch.object(copy_module, "copy_indexes", lambda *a, **k: None):
        copy_module.create_schema_tables(conn, read_conn, params, log)
    conn.execute(f'SELECT COUNT(*) FROM information_schema.tables WHERE table_catalog=\'{DB}\' AND table_name=\'cohort\'')
    return copied, conn.fetchone()[0]


def test_results_pass_keeps_and_does_not_recopy_an_existing_cohort(copy_module):
    copied, cohort_exists = _run(copy_module, _params(protect_webapi_results=True))
    assert copied == ["person"]
    assert cohort_exists == 1


def test_cdm_pass_resets_and_recopies_cohort(copy_module):
    copied, cohort_exists = _run(copy_module, _params())
    assert sorted(copied) == ["cohort", "person"]
    assert cohort_exists == 0  # dropped by the reset; the stubbed copy did not recreate it


# ---------------------------------------------------------------------------
# Structure-only results pass (data marts of WebAPI datasets)
# ---------------------------------------------------------------------------

SRC = "src"
# Tables Atlas, Data Characterization and Patient Analytics write into a data
# mart's results schema after it is built.
WRITTEN_LATER = ["heracles_results", "achilles_result_concept_count", "concept_hierarchy", "cohort"]
SOURCE_RESULTS = WRITTEN_LATER + ["achilles_results", "cohort_definition", "concept"]


def _structure_only_conn(seed_target: bool):
    """A cache with the parent's results schema attached as the source, every table holding rows."""
    conn = duckdb.connect()
    conn.execute(f"ATTACH ':memory:' AS {DB}")
    conn.execute(f"ATTACH ':memory:' AS {SRC}")
    conn.execute(f'CREATE SCHEMA "{DB}"."{SCHEMA}"')
    conn.execute(f'CREATE SCHEMA "{SRC}"."{SCHEMA}"')
    for table in SOURCE_RESULTS:
        conn.execute(f'CREATE TABLE "{SRC}"."{SCHEMA}"."{table}" (id BIGINT, label VARCHAR)')
        conn.execute(f"INSERT INTO \"{SRC}\".\"{SCHEMA}\".\"{table}\" VALUES (1, 'parent'), (2, 'parent')")
    if seed_target:
        for table in WRITTEN_LATER:
            conn.execute(f'CREATE TABLE "{DB}"."{SCHEMA}"."{table}" (id BIGINT, label VARCHAR)')
            conn.execute(f"INSERT INTO \"{DB}\".\"{SCHEMA}\".\"{table}\" VALUES (7, 'data mart')")
    return conn


def _run_structure_only(copy_module, conn, **kw):
    read_conn = SimpleNamespace(
        get_table_names=lambda schema: list(SOURCE_RESULTS),
        get_columns=lambda schema, table: ["id", "label"],
        get_indexes_for_table=lambda schema, table: [],
        get_indexes_for_pk=lambda schema, table: {},
        tenant_configs=SimpleNamespace(dialect="postgres"),
    )
    copied = []
    copy_module.prefect_flow_run = SimpleNamespace(id="run-1")
    params = _params(
        source_database=SRC, structure_only=True, protect_webapi_results=True, **kw
    )
    with mock.patch.object(copy_module, "copy_table_task", lambda w, r, p, q, s: copied.append(q.table)):
        copy_module.create_schema_tables(conn, read_conn, params, logging.getLogger("t"))
    return copied


def _target_tables(conn):
    return {
        row[0]: conn.execute(f'SELECT COUNT(*) FROM "{DB}"."{SCHEMA}"."{row[0]}"').fetchone()[0]
        for row in conn.execute(
            "SELECT table_name FROM information_schema.tables "
            f"WHERE table_catalog = '{DB}' AND table_schema = '{SCHEMA}'"
        ).fetchall()
    }


def test_structure_only_first_build_creates_every_results_table_empty_without_concept(copy_module):
    conn = _structure_only_conn(seed_target=False)
    copied = _run_structure_only(copy_module, conn)

    assert copied == []
    expected = {t: 0 for t in SOURCE_RESULTS if t != "concept"}
    # The bookkeeping tables are dropped once the pass completes.
    assert _target_tables(conn) == expected


def test_structure_only_rebuild_keeps_rows_written_into_the_data_mart(copy_module):
    from create_cachedb_file_plugin.checkpoint import ensure_status_tables, mark_in_progress

    conn = _structure_only_conn(seed_target=True)
    # A checkpoint left IN_PROGRESS is what freshCopy discards on a copy pass;
    # a structure-only pass must not discard anything.
    ensure_status_tables(conn, DB, SCHEMA, logging.getLogger("t"))
    mark_in_progress(conn, DB, SCHEMA, "heracles_results", "plan-a", 4, 100)
    copied = _run_structure_only(copy_module, conn, fresh_copy=True)

    assert copied == []
    tables = _target_tables(conn)
    assert {t: tables[t] for t in WRITTEN_LATER} == {t: 1 for t in WRITTEN_LATER}
    assert conn.execute(f'SELECT label FROM "{DB}"."{SCHEMA}"."cohort"').fetchall() == [("data mart",)]
    assert tables["achilles_results"] == 0 and tables["cohort_definition"] == 0
    assert "concept" not in tables


def test_structure_only_never_creates_a_concept_table_even_when_listed_by_a_table_filter(copy_module):
    conn = _structure_only_conn(seed_target=False)
    _run_structure_only(copy_module, conn, table_filter={"concept": ["id"], "cohort": ["id"]})

    assert _target_tables(conn) == {"cohort": 0}


def test_structure_only_resumes_without_recreating_completed_tables(copy_module):
    from create_cachedb_file_plugin.checkpoint import ensure_status_tables, mark_complete, mark_in_progress

    conn = _structure_only_conn(seed_target=False)
    log = logging.getLogger("t")
    # An interrupted earlier attempt already finished cohort_definition.
    ensure_status_tables(conn, DB, SCHEMA, log)
    mark_in_progress(conn, DB, SCHEMA, "cohort_definition", "structure-only", 0, 0)
    mark_complete(conn, DB, SCHEMA, "cohort_definition")
    shells = []
    original = copy_module.create_empty_target_table_if_absent
    with mock.patch.object(
        copy_module, "create_empty_target_table_if_absent",
        lambda w, p, q, s: (shells.append(q.table), original(w, p, q, s)),
    ):
        _run_structure_only(copy_module, conn)

    assert "cohort_definition" not in shells
    assert sorted(shells) == sorted(t for t in SOURCE_RESULTS if t not in ("concept", "cohort_definition"))


# ---------------------------------------------------------------------------
# Vocabulary tables in a data mart's CDM pass
# ---------------------------------------------------------------------------

CDM = "cdm"
CDM_SOURCE_TABLES = ["person", "observation_period", "measurement", "concept", "vocabulary", "concept_ancestor"]
TABLE_FILTER = {"person": ["person_id"], "observation_period": ["person_id"]}


def _run_cdm_pass(copy_module, conn, **kw):
    """The CDM pass with vocab and CDM in one schema; the stubbed copy creates each target table."""
    read_conn = SimpleNamespace(
        get_table_names=lambda schema: list(CDM_SOURCE_TABLES),
        tenant_configs=SimpleNamespace(dialect="postgres"),
    )
    copied = []

    def fake_copy(w, r, p, q, s):
        copied.append(q.table)
        w.execute(f'CREATE TABLE "{DB}"."{CDM}"."{q.table}" (id BIGINT)')

    copy_module.prefect_flow_run = SimpleNamespace(id="run-1")
    params = _params(source_schema=CDM, target_schema=CDM, vocab_schema=CDM, table_filter=TABLE_FILTER, **kw)
    with mock.patch.object(copy_module, "copy_table_task", fake_copy), \
         mock.patch.object(copy_module, "copy_indexes", lambda *a, **k: None):
        copy_module.create_schema_tables(conn, read_conn, params, logging.getLogger("t"))
    return copied


def test_data_mart_build_copies_the_vocabulary_once_even_when_the_table_filter_omits_it(copy_module):
    conn = _structure_only_conn(seed_target=False)
    conn.execute(f'CREATE SCHEMA "{DB}"."{CDM}"')

    copied = _run_cdm_pass(copy_module, conn, include_vocab_tables=True)
    _run_structure_only(copy_module, conn)

    assert sorted(copied) == sorted(["person", "observation_period", "concept", "vocabulary", "concept_ancestor"])
    concept_schemas = conn.execute(
        "SELECT table_schema FROM information_schema.tables "
        f"WHERE table_catalog = '{DB}' AND table_name = 'concept'"
    ).fetchall()
    assert concept_schemas == [(CDM,)]


def test_a_normal_build_copies_only_the_tables_in_the_table_filter(copy_module):
    conn = duckdb.connect()
    conn.execute(f"ATTACH ':memory:' AS {DB}")
    conn.execute(f'CREATE SCHEMA "{DB}"."{CDM}"')

    copied = _run_cdm_pass(copy_module, conn)

    assert sorted(copied) == ["observation_period", "person"]


def _run_cdm_pass_recording_queries(copy_module, **kw):
    conn = _structure_only_conn(seed_target=False)
    conn.execute(f'CREATE SCHEMA "{DB}"."{CDM}"')
    read_conn = SimpleNamespace(
        get_table_names=lambda schema: list(CDM_SOURCE_TABLES),
        tenant_configs=SimpleNamespace(dialect="postgres"),
    )
    seen = {}

    def fake_copy(w, r, p, q, s):
        seen[q.table] = q
        w.execute(f'CREATE TABLE "{DB}"."{CDM}"."{q.table}" (id BIGINT)')

    copy_module.prefect_flow_run = SimpleNamespace(id="run-1")
    params = _params(source_schema=CDM, target_schema=CDM, vocab_schema=CDM, include_vocab_tables=True, **kw)
    with mock.patch.object(copy_module, "copy_table_task", fake_copy), \
         mock.patch.object(copy_module, "copy_indexes", lambda *a, **k: None):
        copy_module.create_schema_tables(conn, read_conn, params, logging.getLogger("t"))
    return seen


def test_vocabulary_tables_added_to_a_table_filtered_data_mart_are_copied_whole_under_patient_and_date_filters(copy_module):
    seen = _run_cdm_pass_recording_queries(
        copy_module, table_filter=TABLE_FILTER,
        patient_filter=[1, 2], timestamp_filter="2020-01-01 23:59:59",
    )

    assert seen["concept"].apply_filters is False
    assert seen["vocabulary"].apply_filters is False
    assert seen["person"].apply_filters is True
    assert seen["person"].patient_filter_col == "person_id"
    assert seen["observation_period"].apply_filters is True


def test_a_vocabulary_table_the_user_chose_keeps_the_filters(copy_module):
    seen = _run_cdm_pass_recording_queries(
        copy_module,
        table_filter={"person": ["person_id"], "concept": ["concept_id", "valid_start_date"]},
        timestamp_filter="2020-01-01 23:59:59",
    )

    assert seen["concept"].apply_filters is True
    assert seen["concept"].timestamp_filter_col == "valid_start_date"
    assert seen["vocabulary"].apply_filters is False


def test_without_a_table_filter_every_table_keeps_the_patient_and_date_filters(copy_module):
    seen = _run_cdm_pass_recording_queries(copy_module, patient_filter=[1], timestamp_filter="2020-01-01 23:59:59")

    assert all(q.apply_filters for q in seen.values())
    assert sorted(seen) == sorted(CDM_SOURCE_TABLES)


def test_expanding_star_columns_finds_the_filter_columns_unless_the_table_is_exempt(copy_module):
    from create_cachedb_file_plugin.types import QueryColumns

    columns = ["Concept_Id", "VALID_START_DATE"]
    filtered = copy_module.expand_query_columns(QueryColumns("concept", ["*"], None, None), columns)
    assert filtered.timestamp_filter_col == "VALID_START_DATE"

    exempt = copy_module.expand_query_columns(QueryColumns("concept", ["*"], None, None, apply_filters=False), columns)
    assert exempt.columns_to_copy == columns
    assert exempt.patient_filter_col is None and exempt.timestamp_filter_col is None
