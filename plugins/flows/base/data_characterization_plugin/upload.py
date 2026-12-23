"""Loads Achilles results that an admin uploaded, instead of running Achilles."""

import os
import tempfile
import zipfile
from contextlib import contextmanager

import pandas as pd
import sqlalchemy as sa

from .types import AchillesTableLocation
from .utils import is_safe_schema_name, run_sql_statements

from _shared_flow_utils.types import SupportedDatabaseDialects

STRATA = [f"stratum_{n}" for n in range(1, 6)]
INTEGERS = ["analysis_id", "count_value", "is_default"]
DECIMALS = [
    f"{name}_value"
    for name in ("min", "max", "avg", "stdev", "median", "p10", "p25", "p75", "p90")
]

ACHILLES_TABLES = {
    "achilles_results": ["analysis_id", *STRATA, "count_value"],
    "achilles_results_dist": ["analysis_id", *STRATA, "count_value", *DECIMALS],
    "achilles_analysis": [
        "analysis_id", "analysis_name", *[f"{s}_name" for s in STRATA], "is_default", "category",
    ],
}
# Older Achilles versions don't export these.
OPTIONAL_COLUMNS = {"is_default", "category"}

STAGING_SUFFIX = "_upload"
CHUNK_ROWS = 10_000


def column_types(table: str, is_trex: bool) -> dict:
    """The table's columns, as DuckDB types for trex and SQLAlchemy types for a source database."""
    integer, bigint, decimal, string = (
        ("INTEGER", "BIGINT", "DOUBLE", "VARCHAR")
        if is_trex
        else (sa.Integer(), sa.BigInteger(), sa.Double(), sa.String(1000))
    )
    types = {"analysis_id": integer, "is_default": integer, "count_value": bigint}
    types.update(dict.fromkeys(DECIMALS, decimal))
    return {column: types.get(column, string) for column in ACHILLES_TABLES[table]}


def to_integer(value: str) -> int:
    # R writes 100000 as 1e+05. Going through float only then keeps large counts exact.
    try:
        return int(value)
    except ValueError:
        return int(float(value))


def read_chunks(source, table: str, chunk_rows: int = CHUNK_ROWS):
    """Yield rows as tuples in the order of ACHILLES_TABLES; empty and NA become None."""
    columns = ACHILLES_TABLES[table]
    for chunk in pd.read_csv(
        source, dtype=str, chunksize=chunk_rows, keep_default_na=False, na_values=["", "NA"],
        encoding="utf-8-sig",
    ):
        chunk.columns = [str(column).strip().lower() for column in chunk.columns]
        missing = set(columns) - set(chunk.columns)
        if missing - OPTIONAL_COLUMNS:
            raise ValueError(f"{table} has no column {', '.join(sorted(missing))}")
        chunk = chunk.reindex(columns=columns).astype(object)
        chunk = chunk.where(chunk.notna(), None)
        for column in columns:
            convert = (
                to_integer if column in INTEGERS else float if column in DECIMALS else None
            )
            if convert:
                chunk[column] = pd.Series(
                    [None if v is None else convert(v) for v in chunk[column]],
                    index=chunk.index, dtype=object,
                )
        yield list(chunk.itertuples(index=False, name=None))


@contextmanager
def open_table(folder: str, location: AchillesTableLocation):
    path = os.path.join(folder, os.path.basename(location.file))
    if location.entry is None:
        with open(path, "rb") as f:
            yield f
        return
    with zipfile.ZipFile(path) as archive, archive.open(location.entry) as f:
        yield f


def insert_rows(dbdao, schema: str, table: str, columns: list[str], rows: list[tuple]):
    if dbdao.dialect == SupportedDatabaseDialects.TREX:
        dbdao.batch_insert_values(schema, table, columns, rows)
        return
    target = sa.table(table, *[sa.column(c) for c in columns], schema=schema)
    with dbdao.engine.begin() as connection:
        connection.execute(sa.insert(target), [dict(zip(columns, row)) for row in rows])


def check_vocabulary(dbdao, vocab_schema: str):
    for table in ("concept", "concept_ancestor"):
        if not dbdao.check_table_exists(vocab_schema, table):
            raise ValueError(f"The vocabulary table {vocab_schema}.{table} does not exist")


def swap_statements(schema: str, existing: set[str], dialect: str) -> list[str]:
    """Replace each Achilles table by its loaded staging table."""
    statements = []
    for table in ACHILLES_TABLES:
        staging = f"{table}{STAGING_SUFFIX}"
        if table in existing:
            statements.append(f"DROP TABLE {schema}.{table}")
        statements.append(
            f"RENAME TABLE {schema}.{staging} TO {table}"
            if dialect == SupportedDatabaseDialects.HANA
            else f"ALTER TABLE {schema}.{staging} RENAME TO {table}"
        )
    return statements


def drop_staging_tables(dbdao, schema: str):
    for table in ACHILLES_TABLES:
        staging = f"{table}{STAGING_SUFFIX}"
        if dbdao.check_table_exists(schema, staging):
            dbdao.drop_table(schema, staging)


def load_achilles_tables(
    dbdao, schema: str, folder: str, tables: dict[str, AchillesTableLocation], logger
):
    """
    Load the CSVs into staging tables and swap them in only when all are complete,
    so a failed load leaves the results Atlas shows as they were.
    """
    if not is_safe_schema_name(schema):
        raise ValueError(f"Unsafe schema name: {schema}")
    is_trex = dbdao.dialect == SupportedDatabaseDialects.TREX
    drop_staging_tables(dbdao, schema)
    try:
        for table, columns in ACHILLES_TABLES.items():
            staging = f"{table}{STAGING_SUFFIX}"
            dbdao.create_table(schema, staging, column_types(table, is_trex))
            count = 0
            with open_table(folder, tables[table]) as source:
                for rows in read_chunks(source, table):
                    insert_rows(dbdao, schema, staging, columns, rows)
                    count += len(rows)
            logger.info(f"Loaded {count} rows for {schema}.{table}")
        existing = {t for t in ACHILLES_TABLES if dbdao.check_table_exists(schema, t)}
        statements = swap_statements(schema, existing, dbdao.dialect)
        if is_trex:
            with dbdao._get_connection(autocommit=False) as connection:
                for statement in statements:
                    dbdao.execute_sql(statement, con=connection)
        else:
            run_sql_statements(dbdao.engine, ";".join(statements))
    except Exception:
        drop_staging_tables(dbdao, schema)
        raise


@contextmanager
def downloaded_files(storage, node_id: str, files: list[str], logger):
    """The uploaded files in a temporary folder; the stored copies are deleted afterwards."""
    try:
        with tempfile.TemporaryDirectory() as folder:
            for file in files:
                storage.download_file_to_path(node_id, file, folder)
            yield folder
    finally:
        for file in files:
            try:
                storage.delete_file(node_id, file)
            except Exception as e:
                logger.warning(f"Could not delete the uploaded file '{file}': {e}")
