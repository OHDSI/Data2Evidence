import logging
import zipfile
from contextlib import contextmanager

import duckdb
import pytest
import sqlalchemy as sa

from data_characterization_plugin.types import (
    AchillesTableLocation,
    DCOptionsType,
    DCUploadOptionsType,
)
from data_characterization_plugin.upload import (
    ACHILLES_TABLES,
    check_vocabulary,
    column_types,
    downloaded_files,
    load_achilles_tables,
    swap_statements,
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

    def execute_sql(self, statement, con=None):
        con.execute(statement)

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


def test_vocabulary_must_exist(dao):
    with pytest.raises(ValueError, match="main.concept does not exist"):
        check_vocabulary(dao, SCHEMA)
    dao.create_table(SCHEMA, "concept", column_types("achilles_analysis", dao.dialect == "trex"))
    dao.create_table(SCHEMA, "concept_ancestor", column_types("achilles_analysis", dao.dialect == "trex"))
    check_vocabulary(dao, SCHEMA)


def test_steps_after_the_load_keep_the_uploaded_tables():
    assert not set(tables_to_drop(False)) & set(ACHILLES_TABLES)
