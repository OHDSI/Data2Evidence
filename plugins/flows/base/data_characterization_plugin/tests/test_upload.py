import logging
from contextlib import contextmanager

import duckdb
import pytest

from data_characterization_plugin.types import AchillesTableLocation
from data_characterization_plugin.upload import (
    ACHILLES_TABLES,
    load_achilles_tables,
    publish_results,
    staging_schema,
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

    def create_schema(self, schema):
        self.con.execute(f"CREATE SCHEMA {schema}")

    def drop_schema(self, schema, cascade=False):
        self.con.execute(f"DROP SCHEMA IF EXISTS {schema} CASCADE")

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


def test_the_old_results_stay_until_all_new_ones_are_built(dao, tmp_path):
    def run(count, fail=False):
        write_files(tmp_path, RESULTS.replace("1e+05", count))
        with staging_schema(dao, SCHEMA, "run-1") as staging:
            load_achilles_tables(dao, staging, str(tmp_path), TABLES, logger)
            dao.query(f"CREATE TABLE {staging}.concept_hierarchy AS SELECT '{count}' AS source")
            if fail:
                assert shown() == [(5, "5")]
                raise RuntimeError("Atlas can't be reached")
            publish_results(dao, staging, SCHEMA)

    def shown():
        return dao.query(
            "SELECT count_value, source FROM achilles_results, concept_hierarchy WHERE analysis_id = 1"
        )

    run("5")
    with pytest.raises(RuntimeError):
        run("7", fail=True)
    assert shown() == [(5, "5")]
    run("7")
    assert shown() == [(7, "7")]
    assert not dao.query("SELECT 1 FROM information_schema.schemata WHERE schema_name LIKE '%run_1'")
