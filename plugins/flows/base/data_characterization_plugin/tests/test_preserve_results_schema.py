"""A run that writes into a results schema shared with Atlas (preserveResultsSchema).

flow.py imports prefect, rpy2 and the shared DAO stack, none of which this suite
installs, so they are stubbed while flow.py is imported.
"""

import importlib
import logging
import sys
from contextlib import contextmanager
from types import ModuleType, SimpleNamespace
from unittest import mock

import duckdb
import pytest

from data_characterization_plugin.types import AchillesParams, DCOptionsType
from data_characterization_plugin.utils import (
    RESULTS_SCHEMA_TABLES,
    assert_cache_catalog,
    tables_to_drop,
)

DC_OWNED = {"concept_hierarchy", "achilles_result_concept_count"}

# Shaped like the `parameters.options` jobplugins posts for a data mart run,
# including keys DCOptionsType does not declare.
JOBPLUGINS_PAYLOAD = {
    "schemaName": "cdm",
    "databaseCode": "db1",
    "cacheId": "datamart_cache",
    "datasetId": "datamart-id",
    "cdmVersionNumber": "5.4",
    "vocabSchemaName": "cdm",
    "comment": "first run",
    "resultsSchema": "cdm_results",
    "excludeAnalysisIds": "",
    "releaseId": "release-1",
    "releaseDate": "2026-12-01",
    "executeConceptRecordCount": True,
    "useSourceConnection": False,
    "webapiSourceKey": "datamart-id",
    "preserveResultsSchema": True,
}


def _options(**overrides):
    return DCOptionsType(**{**JOBPLUGINS_PAYLOAD, **overrides})


# Options


def test_the_jobplugins_payload_sets_the_option():
    opts = DCOptionsType(**JOBPLUGINS_PAYLOAD)
    assert opts.preserveResultsSchema is True


def test_the_option_survives_into_the_achilles_parameters():
    opts = DCOptionsType(**JOBPLUGINS_PAYLOAD)
    params = AchillesParams(
        **opts.model_dump(), setDBDriverEnv="", connectionDetails=""
    )
    assert params.preserveResultsSchema is True


def test_the_option_defaults_to_off():
    payload = {k: v for k, v in JOBPLUGINS_PAYLOAD.items() if k != "preserveResultsSchema"}
    opts = DCOptionsType(**payload)
    assert opts.preserveResultsSchema is False
    # the payload still carries a webapiSourceKey, so the run does not own the schema
    assert opts.owns_results_schema is False
    assert DCOptionsType(**{**payload, "webapiSourceKey": None}).owns_results_schema is True


@pytest.mark.parametrize(
    "use_source, preserve, key, owns",
    [
        (False, False, None, True),  # legacy trex run: throwaway schema
        (False, False, "abc", False),  # webapi dataset without the flag: Atlas shares the schema
        (False, True, None, False),  # fixed schema, no key
        (False, True, "abc", False),  # data mart run
        (True, True, "abc", False),  # webapi run on the source
        (True, False, "abc", False),
        (True, False, None, False),  # any other source-connection run (e.g. HANA)
        (True, True, None, False),
    ],
)
def test_who_owns_the_results_schema(use_source, preserve, key, owns):
    opts = _options(
        useSourceConnection=use_source, preserveResultsSchema=preserve, webapiSourceKey=key
    )
    assert opts.owns_results_schema is owns


def test_the_webapi_key_does_not_change_the_catalog_guard():
    assert _options(webapiSourceKey=None).checks_cache_catalog is True
    assert _options(preserveResultsSchema=False, webapiSourceKey="abc").checks_cache_catalog is False


# Drop list


def test_a_shared_schema_drops_only_dc_owned_tables():
    opts = _options()
    assert opts.use_trex_connection is True
    assert set(tables_to_drop(opts.owns_results_schema)) == DC_OWNED


def test_a_trex_run_without_the_option_still_drops_every_results_table():
    opts = _options(preserveResultsSchema=False, webapiSourceKey=None)
    assert tables_to_drop(opts.owns_results_schema) == RESULTS_SCHEMA_TABLES


# Catalog guard


def test_the_guard_runs_for_a_trex_run_on_its_own_cache():
    assert _options().checks_cache_catalog is True


@pytest.mark.parametrize(
    "overrides",
    [
        # webapi run on the source connection: there is no cache catalog to be on
        {"useSourceConnection": True, "cacheId": "db1-cache"},
        {"preserveResultsSchema": False},
        {"cacheId": "db1"},  # no USE is issued when the cache is the database itself
        {"cacheId": None},
    ],
)
def test_the_guard_does_not_run(overrides):
    assert _options(**overrides).checks_cache_catalog is False


class _SameSession:
    """psycopg2-like: cursors share the connection's session (DuckDB's do not)."""

    def __init__(self, con):
        self.con = con

    @contextmanager
    def cursor(self):
        yield self.con


class _DuckDao:
    """A DAO whose connection tries `USE <use>` and, like trex, ignores a failure."""

    def __init__(self, use: str):
        self.use = use

    @contextmanager
    def _get_connection(self):
        con = duckdb.connect()
        con.execute("ATTACH ':memory:' AS datamart_cache")
        try:
            con.execute(f'USE "{self.use}"')
        except duckdb.Error:
            pass
        try:
            yield _SameSession(con)
        finally:
            con.close()


def test_the_guard_passes_on_the_cache_catalog():
    assert_cache_catalog(_DuckDao("datamart_cache"), "datamart_cache")


def test_the_guard_fails_when_use_left_the_default_catalog():
    with pytest.raises(RuntimeError, match="'memory', not the dataset's cache 'datamart_cache'"):
        assert_cache_catalog(_DuckDao("missing_cache"), "datamart_cache")


# flow.py


class _FakeTask:
    def __init__(self, name, on_failure=None):
        self.name = name
        self.on_failure = on_failure
        self.calls = []

    def with_options(self, on_failure=None, **_):
        wrapped = _FakeTask(self.name, on_failure)
        wrapped.calls = self.calls
        return wrapped

    def __call__(self, *args, **kwargs):
        self.calls.append((args, self.on_failure))


_STUBBED = [
    "rpy2", "rpy2.rinterface_lib", "rpy2.rinterface_lib.embedded",
    "prefect", "prefect.variables", "prefect.logging", "prefect.artifacts",
    "_shared_flow_utils", "_shared_flow_utils.api", "_shared_flow_utils.api.WebAPI",
    "_shared_flow_utils.api.PrefectAPI",
    "_shared_flow_utils.dao", "_shared_flow_utils.dao.DBDao",
    "_shared_flow_utils.dao.trexdao", "_shared_flow_utils.create_dataset_tasks",
    "_shared_flow_utils.types", "_shared_flow_utils.rutils",
]


@pytest.fixture()
def flow_module():
    saved = {n: sys.modules.get(n) for n in _STUBBED + ["data_characterization_plugin.flow"]}
    for n in _STUBBED:
        sys.modules[n] = mock.MagicMock()
    passthrough = lambda *a, **k: (lambda f: f)
    sys.modules["prefect"].task = passthrough
    sys.modules["prefect"].flow = passthrough
    sys.modules["rpy2.rinterface_lib.embedded"].RRuntimeError = type("RRuntimeError", (Exception,), {})
    tasks = ModuleType("_shared_flow_utils.create_dataset_tasks")
    tasks.is_safe_schema_name = lambda schema: True
    for name in ("create_schema_task", "create_and_assign_roles_task",
                 "enable_and_create_audit_policies_task", "drop_schema_hook"):
        setattr(tasks, name, mock.MagicMock(name=name))
    sys.modules["_shared_flow_utils.create_dataset_tasks"] = tasks
    sys.modules["_shared_flow_utils.types"].SupportedDatabaseDialects = SimpleNamespace(
        HANA=SimpleNamespace(value="hana"), TREX="trex", BIGQUERY="bigquery"
    )
    sys.modules.pop("data_characterization_plugin.flow", None)
    try:
        yield importlib.import_module("data_characterization_plugin.flow")
    finally:
        for n, m in saved.items():
            if m is None:
                sys.modules.pop(n, None)
            else:
                sys.modules[n] = m


class _Dao:
    dialect = "trex"

    def __init__(self, tables):
        self.tables = set(tables)
        self.dropped = []

    def check_schema_exists(self, schema):
        return True

    def check_table_exists(self, schema, table):
        return table in self.tables

    def drop_table(self, schema, table, cascade=False):
        self.dropped.append(table)


def _run_create_results_schema(
    flow_module, monkeypatch, tmp_path, owns_results_schema, use_trex_connection=True
):
    migration = tmp_path / "flows" / "data_characterization_plugin" / "db" / "migrations" / "trex"
    migration.mkdir(parents=True)
    (migration / "concept_hierarchy.sql").write_text("SELECT 1;")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("plugin_name", "data_characterization_plugin")

    tables = _FakeTask("create_results_tables")
    roles = _FakeTask("create_and_assign_roles_task")
    monkeypatch.setattr(flow_module, "create_results_tables", tables)
    monkeypatch.setattr(flow_module, "create_and_assign_roles_task", roles)

    dao = _Dao(RESULTS_SCHEMA_TABLES)
    flow_module.create_results_schema(
        "cdm_results", "cache.cdm", dao, logging.getLogger("test"),
        use_trex_connection=use_trex_connection,
        owns_results_schema=owns_results_schema,
    )
    return dao, tables, roles


def test_a_shared_schema_run_keeps_atlas_tables_and_attaches_no_hook(
    flow_module, monkeypatch, tmp_path
):
    opts = _options()
    dao, tables, roles = _run_create_results_schema(
        flow_module, monkeypatch, tmp_path, opts.owns_results_schema
    )
    assert set(dao.dropped) == DC_OWNED
    assert [on_failure for _, on_failure in tables.calls] == [None]
    assert [on_failure for _, on_failure in roles.calls] == [None]


def test_a_trex_run_without_the_option_is_unchanged(flow_module, monkeypatch, tmp_path):
    opts = _options(preserveResultsSchema=False, webapiSourceKey=None)
    dao, tables, roles = _run_create_results_schema(
        flow_module, monkeypatch, tmp_path, opts.owns_results_schema
    )
    assert dao.dropped == RESULTS_SCHEMA_TABLES
    assert len(tables.calls) == 1 and tables.calls[0][1] is not None
    assert len(roles.calls) == 1 and roles.calls[0][1] is not None


@pytest.mark.parametrize("use_trex_connection", [True, False])
@pytest.mark.parametrize("owns_results_schema", [True, False])
def test_the_role_step_follows_the_connection_not_schema_ownership(
    flow_module, monkeypatch, tmp_path, use_trex_connection, owns_results_schema
):
    _, _, roles = _run_create_results_schema(
        flow_module, monkeypatch, tmp_path, owns_results_schema, use_trex_connection
    )
    assert len(roles.calls) == int(use_trex_connection)


def test_no_drop_schema_hook_for_a_shared_schema(flow_module):
    task = _FakeTask("execute_achilles")
    assert flow_module.with_drop_schema_on_failure(task, None, "cdm_results", False) is task


def test_a_drop_schema_hook_for_an_owned_schema(flow_module):
    task = _FakeTask("execute_achilles")
    wrapped = flow_module.with_drop_schema_on_failure(task, None, "cdm_results", True)
    assert wrapped is not task and len(wrapped.on_failure) == 1
