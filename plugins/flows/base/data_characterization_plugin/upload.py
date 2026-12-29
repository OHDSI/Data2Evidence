"""Loads Achilles results that an admin uploaded, instead of running Achilles."""

import json
import os
import tempfile
import time
import zipfile
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

import pandas as pd
from jwt import decode
from prefect.client.orchestration import get_client
from prefect.client.schemas.filters import (
    FlowRunFilter,
    FlowRunFilterName,
    FlowRunFilterState,
    FlowRunFilterStateType,
)
from prefect.client.schemas.objects import StateType

from .types import AchillesTableLocation
from .utils import is_safe_schema_name

from _shared_flow_utils.api.PrefectAPI import GetAuthTokens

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

# With the tables built from them: kept from the last upload until the new ones are published.
REPORT_TABLES = [*ACHILLES_TABLES, "concept_hierarchy", "achilles_result_concept_count"]

STAGING_SUFFIX = "_upload"
PREVIOUS_SUFFIX = "_previous"
CHUNK_ROWS = 10_000

ACTIVE_STATES = [StateType.SCHEDULED, StateType.PENDING, StateType.RUNNING, StateType.PAUSED]
WAIT_POLL_SECONDS = 10
# Short, because a waiting load takes a worker slot and its user's token expires.
WAIT_TIMEOUT_SECONDS = 10 * 60
# A run whose worker was killed stays RUNNING. jobplugins' DcUploadService uses the same limit.
DEAD_AFTER = timedelta(hours=2)
# For the steps between the swap and showing the results in Atlas.
MIN_TOKEN_SECONDS = 2 * 60
# jobplugins reads it, as the run's parameters only have the vocabularies to try.
VOCABULARY_LABEL = "d2e.vocabSchemaName"


def wait_for_earlier_loads(flow_run_id: str, dataset_id: str, logger):
    """Two loads of one dataset would write the same tables, so the later one waits."""
    client = get_client(sync_client=True)
    created = client.read_flow_run(flow_run_id).created
    active = FlowRunFilter(
        name=FlowRunFilterName(any_=[f"DC_upload_{dataset_id}"]),
        state=FlowRunFilterState(type=FlowRunFilterStateType(any_=ACTIVE_STATES)),
    )
    deadline = time.monotonic() + WAIT_TIMEOUT_SECONDS
    while any(
        str(run.id) != str(flow_run_id) and run.created < created and not is_dead(run)
        for run in client.read_flow_runs(flow_run_filter=active)
    ):
        if time.monotonic() > deadline:
            raise TimeoutError("An earlier load of this dataset is still running")
        logger.info("Waiting for an earlier load of this dataset")
        time.sleep(WAIT_POLL_SECONDS)


def is_dead(run) -> bool:
    return bool(run.start_time) and datetime.now(timezone.utc) - run.start_time > DEAD_AFTER


def check_token_lasts():
    """Stop while the old results are still there: Atlas can't be updated without a valid token."""
    if GetAuthTokens.auth_token is None:  # development
        return
    token = GetAuthTokens.auth_token.get_secret_value().split()[-1]
    expires = decode(token, options={"verify_signature": False}).get("exp")
    if expires and expires - time.time() < MIN_TOKEN_SECONDS:
        raise RuntimeError("The login of the user who uploaded has expired. Upload the files again.")


def save_used_vocabulary(flow_run_id: str, vocab_schema: str):
    get_client(sync_client=True).update_flow_run_labels(
        flow_run_id, {VOCABULARY_LABEL: vocab_schema}
    )


def column_types(table: str) -> dict:
    types = {"analysis_id": "INTEGER", "is_default": "INTEGER", "count_value": "BIGINT"}
    types.update(dict.fromkeys(DECIMALS, "DOUBLE"))
    return {column: types.get(column, "VARCHAR") for column in ACHILLES_TABLES[table]}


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
    with zipfile.ZipFile(path) as archive, archive.open(find_entry(archive, location.entry)) as f:
        yield f


def find_entry(archive: zipfile.ZipFile, name: str) -> zipfile.ZipInfo:
    """jobplugins reads names without the UTF-8 flag as Latin-1, Python as cp437."""
    for info in archive.infolist():
        is_utf8 = info.flag_bits & 0x800
        raw = info.orig_filename
        if name == (raw if is_utf8 else raw.encode("cp437").decode("latin-1")):
            return info
    raise ValueError(f"The zip has no file {name}")


def find_vocabulary(dbdao, vocab_schemas: list[str], logger) -> str:
    """The first schema whose vocabulary can be read; a cache build may not have finished."""
    for schema in vocab_schemas:
        try:
            if all(has_rows(dbdao, schema, table) for table in ("concept", "concept_ancestor")):
                return schema
            logger.warning(f"The vocabulary in {schema} is empty")
        except Exception as e:
            logger.warning(f"The vocabulary in {schema} can't be read: {e}")
    raise ValueError(f"No readable vocabulary in {', '.join(vocab_schemas)}")


def has_rows(dbdao, schema: str, table: str) -> bool:
    # Reading it, because trex lists HANA's tables in upper case.
    return bool(dbdao.execute_sql(f"SELECT 1 FROM {schema}.{table} LIMIT 1", fetch=True))


def insert_rows(dbdao, schema: str, table: str, types: dict, rows: list[tuple]):
    """Send the rows as one JSON text: trex parses that much faster than a long VALUES list."""
    data = json.dumps([dict(zip(types, row)) for row in rows]).replace("'", "''")
    dbdao.execute_sql(
        f"INSERT INTO {schema}.{table} ({', '.join(types)}) "
        f"SELECT unnest(from_json('{data}'::JSON, '{json.dumps([types])}'), recursive := true)"
    )


def existing_tables(dbdao, schema: str, suffix: str = "") -> list[str]:
    return [t for t in REPORT_TABLES if dbdao.check_table_exists(schema, f"{t}{suffix}")]


def execute_together(dbdao, statements: list[str]):
    with dbdao._get_connection(autocommit=False) as connection:
        for statement in statements:
            dbdao.execute_sql(statement, con=connection)


def publish_staging_tables(dbdao, schema: str):
    """Put the loaded tables in place and set the previous results aside."""
    execute_together(dbdao, [
        *(f"ALTER TABLE {schema}.{table} RENAME TO {table}{PREVIOUS_SUFFIX}"
          for table in existing_tables(dbdao, schema)),
        *(f"ALTER TABLE {schema}.{table}{STAGING_SUFFIX} RENAME TO {table}"
          for table in ACHILLES_TABLES),
    ])


def restore_previous_results(dbdao, schema: str):
    """Undo publish_staging_tables, also after a killed run. Does nothing if none are set aside."""
    previous = existing_tables(dbdao, schema, PREVIOUS_SUFFIX)
    if not previous:
        return
    execute_together(dbdao, [
        *(f"DROP TABLE {schema}.{table}" for table in existing_tables(dbdao, schema)),
        *(f"ALTER TABLE {schema}.{table}{PREVIOUS_SUFFIX} RENAME TO {table}"
          for table in previous),
    ])


@contextmanager
def previous_results_kept(dbdao, schema: str):
    """Drops the previous results when the steps in here succeed, and restores them otherwise."""
    try:
        yield
        execute_together(dbdao, [
            f"DROP TABLE {schema}.{table}{PREVIOUS_SUFFIX}"
            for table in existing_tables(dbdao, schema, PREVIOUS_SUFFIX)
        ])
    except Exception:
        restore_previous_results(dbdao, schema)
        raise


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
    drop_staging_tables(dbdao, schema)
    restore_previous_results(dbdao, schema)
    try:
        for table in ACHILLES_TABLES:
            staging = f"{table}{STAGING_SUFFIX}"
            dbdao.create_table(schema, staging, column_types(table))
            count = 0
            with open_table(folder, tables[table]) as source:
                for rows in read_chunks(source, table):
                    insert_rows(dbdao, schema, staging, column_types(table), rows)
                    count += len(rows)
            logger.info(f"Loaded {count} rows for {schema}.{table}")
        check_token_lasts()
        publish_staging_tables(dbdao, schema)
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
