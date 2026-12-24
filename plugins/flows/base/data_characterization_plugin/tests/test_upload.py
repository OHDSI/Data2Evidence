import logging
import time
import zipfile
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from contextlib import contextmanager

import duckdb
import jwt
import pytest
import sqlalchemy as sa

from data_characterization_plugin.types import (
    AchillesTableLocation,
    DCOptionsType,
    DCUploadOptionsType,
)
from data_characterization_plugin.upload import (
    ACHILLES_TABLES,
    ACTIVE_STATES,
    check_token_lasts,
    column_types,
    downloaded_files,
    find_entry,
    find_vocabulary,
    insert_rows,
    load_achilles_tables,
    swap_statements,
    wait_for_earlier_loads,
)
from data_characterization_plugin.utils import tables_to_drop
from pydantic import TypeAdapter

logger = logging.getLogger(__name__)
SCHEMA = "main"

RESULTS = '''"","ANALYSIS_ID","STRATUM_1","STRATUM_2","STRATUM_3","STRATUM_4","STRATUM_5","COUNT_VALUE"
"1",1,NA,NA,NA,NA,NA,1e+05
"2",2,"8507","a, ""b""",NA,NA,NA,9007199254740993
'''
DIST = (
    "analysis_id,stratum_1,stratum_2,stratum_3,stratum_4,stratum_5,count_value,min_value,max_value,"
    "avg_value,stdev_value,median_value,p10_value,p25_value,p75_value,p90_value\n"
    "103,,,,,,2694,0,1,0.5,,0,0,0,0,0\n"
)
ANALYSIS = (
    "\ufeffanalysis_id,analysis_name,stratum_1_name,stratum_2_name,stratum_3_name,stratum_4_name,"
    "stratum_5_name\n1,Number of persons,,,,,\n"
)
TABLES = {table: AchillesTableLocation(file=f"{table}.csv") for table in ACHILLES_TABLES}


class DuckDao:
    """TrexDao's calls on a local DuckDB, which is what trex runs."""

    dialect = "trex"

    def __init__(self):
        self.con = duckdb.connect()

    def query(self, sql):
        return self.con.execute(sql).fetchall()

    def check_table_exists(self, schema, table):
        return bool(self.query(
            f"SELECT 1 FROM information_schema.tables WHERE table_schema='{schema}' AND table_name='{table}'"
        ))

    def create_table(self, schema, table, columns):
        body = ", ".join(f"{name} {type_}" for name, type_ in columns.items())
        self.con.execute(f"CREATE TABLE {schema}.{table} ({body})")

    def drop_table(self, schema, table):
        self.con.execute(f"DROP TABLE {schema}.{table}")

    def batch_insert_values(self, schema, table, columns, rows):
        marks = ",".join("?" * len(columns))
        self.con.executemany(
            f"INSERT INTO {schema}.{table} ({','.join(columns)}) VALUES ({marks})", rows
        )

    def execute_sql(self, statement, fetch=False, con=None):
        result = (con or self.con).execute(statement)
        return result.fetchall() if fetch else None

    @contextmanager
    def _get_connection(self, autocommit=True):
        self.con.execute("BEGIN")
        try:
            yield self.con
        except Exception:
            self.con.execute("ROLLBACK")
            raise
        self.con.execute("COMMIT")


class EngineDao:
    """SqlAlchemyDao's calls on SQLite."""

    dialect = "postgres"

    def __init__(self):
        self.engine = sa.create_engine("sqlite://", poolclass=sa.pool.StaticPool)

    def query(self, sql):
        with self.engine.connect() as connection:
            return [tuple(row) for row in connection.execute(sa.text(sql))]

    def check_table_exists(self, schema, table):
        return sa.inspect(self.engine).has_table(table, schema)

    def create_table(self, schema, table, columns):
        metadata = sa.MetaData(schema=schema)
        sa.Table(table, metadata, *[sa.Column(n, t) for n, t in columns.items()])
        metadata.create_all(self.engine)

    def drop_table(self, schema, table):
        with self.engine.begin() as connection:
            connection.execute(sa.text(f"DROP TABLE {schema}.{table}"))


def write_files(folder, results=RESULTS):
    for table, text in zip(ACHILLES_TABLES, (results, DIST, ANALYSIS)):
        (folder / f"{table}.csv").write_text(text, encoding="utf-8")


@pytest.fixture(params=[DuckDao, EngineDao])
def dao(request):
    return request.param()


def tables_in(dao):
    names = [t for t in ACHILLES_TABLES] + [f"{t}_upload" for t in ACHILLES_TABLES]
    return [name for name in names if dao.check_table_exists(SCHEMA, name)]


def test_loads_r_and_plain_csvs(dao, tmp_path):
    write_files(tmp_path)
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    assert dao.query("SELECT * FROM achilles_results ORDER BY analysis_id") == [
        (1, None, None, None, None, None, 100000),
        (2, "8507", 'a, "b"', None, None, None, 9007199254740993),
    ]
    assert dao.query("SELECT avg_value, stdev_value FROM achilles_results_dist") == [(0.5, None)]
    assert dao.query("SELECT analysis_name, is_default, category FROM achilles_analysis") == [
        ("Number of persons", None, None)
    ]
    assert tables_in(dao) == list(ACHILLES_TABLES)


def test_loads_from_a_zip(dao, tmp_path):
    write_files(tmp_path)
    with zipfile.ZipFile(tmp_path / "all.zip", "w") as archive:
        for table in ACHILLES_TABLES:
            archive.write(tmp_path / f"{table}.csv", f"export/{table}.csv")
    tables = {
        t: AchillesTableLocation(file="all.zip", entry=f"export/{t}.csv") for t in ACHILLES_TABLES
    }
    load_achilles_tables(dao, SCHEMA, str(tmp_path), tables, logger)
    assert dao.query("SELECT count(*) FROM achilles_results") == [(2,)]


def test_a_new_upload_replaces_the_old_one(dao, tmp_path):
    write_files(tmp_path)
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    write_files(tmp_path, results=RESULTS.replace("1e+05", "7"))
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    assert dao.query("SELECT count_value FROM achilles_results WHERE analysis_id = 1") == [(7,)]


def test_a_failed_upload_keeps_the_old_results(dao, tmp_path):
    write_files(tmp_path)
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    (tmp_path / "achilles_analysis.csv").write_text("analysis_id\n1\n")
    (tmp_path / "achilles_results.csv").write_text(RESULTS.replace("1e+05", "7"))
    with pytest.raises(ValueError, match="achilles_analysis has no column"):
        load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    assert dao.query("SELECT count_value FROM achilles_results WHERE analysis_id = 1") == [(100000,)]
    assert tables_in(dao) == list(ACHILLES_TABLES)


def test_unsafe_schema_is_refused(tmp_path):
    with pytest.raises(ValueError, match="Unsafe schema name"):
        load_achilles_tables(DuckDao(), "a; DROP SCHEMA b", str(tmp_path), TABLES, logger)


def test_hana_renames_with_its_own_syntax():
    assert swap_statements("R", {"achilles_results"}, "hana")[:2] == [
        "DROP TABLE R.achilles_results",
        "RENAME TABLE R.achilles_results_upload TO achilles_results",
    ]


def test_stored_files_are_deleted_even_when_the_load_fails(tmp_path):
    class Storage:
        deleted = []

        def download_file_to_path(self, node_id, filename, filepath):
            with open(f"{filepath}/{filename}", "w") as f:
                f.write("x")

        def delete_file(self, node_id, filename):
            self.deleted.append((node_id, filename))

    storage = Storage()
    with pytest.raises(RuntimeError):
        with downloaded_files(storage, "node", ["a.csv", "b.csv"], logger):
            raise RuntimeError("load failed")
    assert storage.deleted == [("node", "a.csv"), ("node", "b.csv")]


def test_flow_options_tell_an_upload_from_a_run():
    options = TypeAdapter(DCOptionsType | DCUploadOptionsType)
    upload = {
        "upload": {"nodeId": "n", "files": ["a.zip"], "tables": {"achilles_results": {"file": "a.zip"}}},
        "datasetId": "d", "resultsSchema": "r", "vocabSchemaName": "c.v", "webapiSourceKey": "d",
    }
    run = {
        "schemaName": "cdm", "databaseCode": "db", "cdmVersionNumber": "5.4",
        "vocabSchemaName": "v", "resultsSchema": "r",
    }
    assert isinstance(options.validate_python(upload), DCUploadOptionsType)
    assert isinstance(options.validate_python(run), DCOptionsType)


def test_the_first_readable_vocabulary_is_used(dao):
    with pytest.raises(ValueError, match="No readable vocabulary in gone, main"):
        find_vocabulary(dao, ["gone", SCHEMA], logger)
    for table in ("concept", "concept_ancestor"):
        dao.create_table(SCHEMA, table, column_types("achilles_analysis", dao.dialect))
    with pytest.raises(ValueError):  # still being built
        find_vocabulary(dao, [SCHEMA], logger)
    for table in ("concept", "concept_ancestor"):
        insert_rows(dao, SCHEMA, table, ["analysis_id"], [(1,)])
    assert find_vocabulary(dao, ["gone", SCHEMA], logger) == SCHEMA


def test_bigquery_gets_its_own_types_and_a_load_job():
    from sqlalchemy_bigquery import BigQueryDialect

    for table in ACHILLES_TABLES:
        columns = [sa.Column(n, t) for n, t in column_types(table, "bigquery").items()]
        ddl = str(sa.schema.CreateTable(sa.Table(table, sa.MetaData(), *columns)).compile(dialect=BigQueryDialect()))
        assert "DOUBLE" not in ddl
    dao = MagicMock(dialect="bigquery")
    client = dao.engine.raw_connection().driver_connection._client
    client.get_table.return_value.schema = []
    insert_rows(dao, "s", "t", ["a", "b"], [(1, None), (2, "x")])
    assert client.load_table_from_json.call_args.args == ([{"a": 1, "b": None}, {"a": 2, "b": "x"}], "s.t")
    client.load_table_from_json.return_value.result.assert_called_once()


def test_finds_zip_entries_named_without_the_utf8_flag(tmp_path):
    path = tmp_path / "a.zip"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("R__sultats/a.csv", "old")
        archive.writestr("Résultats/b.csv", "new")
    # A tool that writes UTF-8 names without saying so.
    path.write_bytes(path.read_bytes().replace(b"R__sultats", "Résultats".encode()))
    with zipfile.ZipFile(path) as archive:
        assert archive.read(find_entry(archive, "Résultats".encode().decode("latin-1") + "/a.csv")) == b"old"
        assert archive.read(find_entry(archive, "Résultats/b.csv")) == b"new"


def test_a_load_waits_for_earlier_ones_only():
    now = datetime.now(timezone.utc)

    def run(id, created, start_time=None):
        return SimpleNamespace(id=id, created=created, start_time=start_time)

    dead = run("dead", 0, now - timedelta(hours=3))

    client = MagicMock()
    client.read_flow_run.return_value = run("me", 5)
    client.read_flow_runs.side_effect = [
        [run("me", 5), run("old", 1, now - timedelta(minutes=5)), dead],
        [run("me", 5), run("new", 9), dead],
    ]
    module = "data_characterization_plugin.upload"
    with patch(f"{module}.get_client", return_value=client), patch(f"{module}.time.sleep") as sleep:
        wait_for_earlier_loads("me", "ds", logger)
    assert sleep.call_count == 1
    used = client.read_flow_runs.call_args.kwargs["flow_run_filter"]
    assert (used.name.any_, used.state.type.any_) == (["DC_upload_ds"], ACTIVE_STATES)


def test_an_expiring_login_keeps_the_old_results(dao, tmp_path):
    def token(seconds):
        value = jwt.encode({"exp": int(time.time()) + seconds}, "k" * 32)
        return MagicMock(get_secret_value=lambda: f"Bearer {value}")

    tokens = "data_characterization_plugin.upload.GetAuthTokens.auth_token"
    with patch(tokens, token(3600)):
        check_token_lasts()
        write_files(tmp_path)
        load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    write_files(tmp_path, results=RESULTS.replace("1e+05", "7"))
    with patch(tokens, token(30)), pytest.raises(RuntimeError, match="login"):
        load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    assert dao.query("SELECT count_value FROM achilles_results WHERE analysis_id = 1") == [(100000,)]
    assert tables_in(dao) == list(ACHILLES_TABLES)


def test_steps_after_the_load_keep_the_uploaded_tables():
    assert not set(tables_to_drop(False)) & set(ACHILLES_TABLES)
