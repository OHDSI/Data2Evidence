import logging
import zipfile
from contextlib import contextmanager

import duckdb
import pytest

from data_characterization_plugin.types import (
    AchillesTableLocation,
    DCOptionsType,
    DCUploadOptionsType,
)
from data_characterization_plugin.upload import (
    ACHILLES_TABLES,
    column_types,
    find_vocabulary,
    load_achilles_tables,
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


def write_files(folder, results=RESULTS):
    for table, text in zip(ACHILLES_TABLES, (results, DIST, ANALYSIS)):
        (folder / f"{table}.csv").write_text(text, encoding="utf-8")


@pytest.fixture
def dao():
    return DuckDao()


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


def test_a_zip_replaces_the_old_upload(dao, tmp_path):
    write_files(tmp_path)
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    write_files(tmp_path, results=RESULTS.replace("1e+05", "7"))
    with zipfile.ZipFile(tmp_path / "all.zip", "w") as archive:
        for table in ACHILLES_TABLES:
            archive.write(tmp_path / f"{table}.csv", f"export/{table}.csv")
    tables = {
        t: AchillesTableLocation(file="all.zip", entry=f"export/{t}.csv") for t in ACHILLES_TABLES
    }
    load_achilles_tables(dao, SCHEMA, str(tmp_path), tables, logger)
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


def test_flow_options_tell_an_upload_from_a_run():
    options = TypeAdapter(DCOptionsType | DCUploadOptionsType)
    upload = {
        "upload": {"nodeId": "n", "files": ["a.zip"], "tables": {"achilles_results": {"file": "a.zip"}}},
        "datasetId": "d", "resultsSchema": "r", "vocabSchemaName": "c.v", "cacheId": "_d",
        "webapiSourceKey": "d",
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
        dao.create_table(SCHEMA, table, column_types("achilles_analysis"))
    with pytest.raises(ValueError):  # still being built
        find_vocabulary(dao, [SCHEMA], logger)
    for table in ("concept", "concept_ancestor"):
        dao.batch_insert_values(SCHEMA, table, ["analysis_id"], [(1,)])
    assert find_vocabulary(dao, ["gone", SCHEMA], logger) == SCHEMA


def test_steps_after_the_load_keep_the_uploaded_tables():
    assert not set(tables_to_drop(False)) & set(ACHILLES_TABLES)
