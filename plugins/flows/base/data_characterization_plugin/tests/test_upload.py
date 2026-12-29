import logging
from contextlib import contextmanager

import duckdb
import pytest

from data_characterization_plugin.types import AchillesTableLocation
from data_characterization_plugin.upload import (
    ACHILLES_TABLES,
    load_achilles_tables,
    previous_results_kept,
)

logger = logging.getLogger(__name__)
SCHEMA = "main"

RESULTS = '''"","ANALYSIS_ID","STRATUM_1","STRATUM_2","STRATUM_3","STRATUM_4","STRATUM_5","COUNT_VALUE"
"1",1,NA,NA,NA,NA,NA,1e+05
"2",2,"8507","a, ""b"" 'é' \\n 5%",NA,NA,NA,9007199254740993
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
        (2, "8507", 'a, "b" \'é\' \\n 5%', None, None, None, 9007199254740993),
    ]
    assert dao.query("SELECT avg_value, stdev_value FROM achilles_results_dist") == [(0.5, None)]
    assert dao.query("SELECT analysis_name, is_default, category FROM achilles_analysis") == [
        ("Number of persons", None, None)
    ]
    assert tables_in(dao) == list(ACHILLES_TABLES)


def test_a_failed_upload_keeps_the_old_results(dao, tmp_path):
    write_files(tmp_path)
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    (tmp_path / "achilles_analysis.csv").write_text("analysis_id\n1\n")
    (tmp_path / "achilles_results.csv").write_text(RESULTS.replace("1e+05", "7"))
    with pytest.raises(ValueError, match="achilles_analysis has no column"):
        load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    assert dao.query("SELECT count_value FROM achilles_results WHERE analysis_id = 1") == [(100000,)]
    assert tables_in(dao) == list(ACHILLES_TABLES)


def test_a_failure_after_the_load_restores_the_old_results(dao, tmp_path):
    write_files(tmp_path)
    load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
    dao.query("CREATE TABLE concept_hierarchy AS SELECT 'old' AS source")
    (tmp_path / "achilles_results.csv").write_text(RESULTS.replace("1e+05", "7"))

    def publish(fail):
        load_achilles_tables(dao, SCHEMA, str(tmp_path), TABLES, logger)
        with previous_results_kept(dao, SCHEMA):
            dao.query("CREATE TABLE concept_hierarchy AS SELECT 'new' AS source")
            if fail:
                raise RuntimeError("Atlas can't be reached")

    def shown():
        assert not dao.query("SELECT 1 FROM information_schema.tables WHERE table_name LIKE '%_previous'")
        return dao.query(
            "SELECT count_value, source FROM achilles_results, concept_hierarchy WHERE analysis_id = 1"
        )

    with pytest.raises(RuntimeError):
        publish(fail=True)
    assert shown() == [(100000, "old")]
    publish(fail=False)
    assert shown() == [(7, "new")]
