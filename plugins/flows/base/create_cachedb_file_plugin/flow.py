import os
import duckdb
import traceback
from typing import Any

from prefect import flow, task
from prefect.cache_policies import NONE
from prefect.logging import get_run_logger

from .utils import *
from .concurrency_reconciliation import reconcile_stale_concurrency_slots
from .stage_timing import StageName, stage
from .fts import create_fts_index_task, create_fts_index
from .versioninfo import update_dataset_metadata
from .copy import create_schema_tables_task, create_schema_if_not_exists_task, create_schema_if_not_exists, create_schema_tables
from .types import CreateCacheOptions, CreateCDWValidationConfig, CacheFlowAction, CopyParameters

from _shared_flow_utils.dao.DBDao import DBDao
from _shared_flow_utils.dao.daobase import DaoBase
from _shared_flow_utils.types import SupportedDatabaseDialects


os.environ["plugin_name"] = "create_cachedb_file_plugin"


@flow(log_prints=True)
def create_cachedb_file_plugin(options: CreateCacheOptions):
    match options.flow_action_type:
        case CacheFlowAction.CREATE_DATAMART_CACHE:
            create_cache_flow(options, include_vocab_tables=options.results_structure_only)
            if options.runs_results_pass:
                create_results_cache_flow(options)

        case CacheFlowAction.GET_VERSION_INFO:
            update_dataset_metadata(options)


def update_parameters(options: CreateCacheOptions, 
                      field: str, new_value: str) -> CreateCacheOptions:
    # Create a copy of the model with the updated field
    return options.model_copy(update={field: new_value})


def create_results_cache_flow(options: CreateCacheOptions):
    new_options = update_parameters(options, 'schema_name', options.results_schema_name)
    new_options = update_parameters(new_options, 'vocab_schema_name', None)
    new_options = update_parameters(new_options, 'snapshot_copy_config', None)
    final_options = update_parameters(new_options, 'snapshot_schema_name', new_options.schema_name)
    create_cache_flow(final_options, protect_webapi_results=True,
                      structure_only=options.results_structure_only)

def normalize_columns_to_lowercase(file_conn, copy_params: CopyParameters, logger):
    """
    Snowflake preserves UPPERCASE identifiers, so the offline `SELECT *` copy lands
    UPPERCASE column names in the cache (e.g. CDM_VERSION, CONCEPT_ID). Every D2E consumer
    expects lowercase (postgres/OMOP convention) and does `row["cdm_version"]`-style lookups
    on result sets, which miss UPPERCASE keys. Rename any non-lowercase column so the
    Snowflake cache is a drop-in standard OMOP cache and consumers need no per-dialect casing.
    DuckDB allows case-only renames even though identifiers resolve case-insensitively.
    """
    db = copy_params.target_database
    schema = copy_params.target_schema
    rows = file_conn.execute(
        """
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_catalog = ? AND table_schema = ?
        """,
        [db, schema],
    ).fetchall()
    renamed = 0
    for table_name, column_name in rows:
        if column_name != column_name.lower():
            file_conn.execute(
                f'ALTER TABLE "{db}"."{schema}"."{table_name}" '
                f'RENAME COLUMN "{column_name}" TO "{column_name.lower()}"'
            )
            renamed += 1
    logger.info(
        f"Normalized {renamed} column name(s) to lowercase in '{db}'.'{schema}'."
    )


def create_cache_flow(options: CreateCacheOptions, protect_webapi_results: bool = False,
                      structure_only: bool = False, include_vocab_tables: bool = False):
    logger = get_run_logger()
    # Log parameters excluding sensitive patient and timestamp data
    log_data = options.model_dump(exclude={
        'snapshot_copy_config': {'patients_to_be_copied', 'timestamp'}
    })
    logger.info(f"Flow parameters received: {log_data}")
    dbdao = DBDao(database_code=options.database_code, cache_id=options.cache_id)
    logger.info(f"Database dialect identified as '{dbdao.dialect}' for database code '{options.database_code}'.")

    db_credentials = dbdao.tenant_configs
    # Check if dialect is supported for cache/datamart creations
    check_supported_dialects(dbdao.dialect)

    # Load Google service account credentials for BigQuery access.
    if dbdao.dialect == SupportedDatabaseDialects.BIGQUERY.value:
        logger.info("Loading Google service account credentials for BigQuery access...")
        DaoBase.create_service_account_credentials_file(db_credentials)

    # Write the cache into the portal-assigned cache_id catalog/file so that
    # "Update metadata" (which reads the {cacheId} catalog) finds it. Fallback
    # keeps HANA (cacheId == databaseCode) and legacy callers unchanged.
    cache_database = options.cache_id or options.database_code

    copy_params = CopyParameters(
        source_database=f"{options.database_code}__srcdb",
        target_database=cache_database,
        source_schema=options.schema_name,
        target_schema=options.target_schema_name,
        table_filter=options.snapshot_copy_config.table_config_to_dict() if options.snapshot_copy_config else None,
        timestamp_filter=options.snapshot_copy_config.timestamp if options.snapshot_copy_config else None,
        patient_filter=options.snapshot_copy_config.patients_to_be_copied if options.snapshot_copy_config else None,
        fts_tables=options.tables_to_create_duckdb_fts_index,
        limit_statement="",  # Limit 0 only applied to CDW config
        vocab_schema=options.vocab_schema_name,
        chunk_size=options.chunk_size,
        fresh_copy=bool(options.fresh_copy),
        dry_run=bool(options.dry_run),
        protect_webapi_results=protect_webapi_results,
        structure_only=structure_only,
        include_vocab_tables=include_vocab_tables,
    )

    duckdb_file_path = resolve_duckdb_file_path(
        cache_database, get_duckdb_data_folder(logger)
    )

    if dbdao.dialect == SupportedDatabaseDialects.SNOWFLAKE.value:
        logger.info("Snowflake: building cache via single-connection offline DuckDB path.")
        # trex serves and attaches caches by cache_id (<cache_id>.db + catalog <cache_id>), not
        # database_code. Build the offline cache into that same file/catalog so every cache
        # consumer (terminology-svc, analytics-svc, DQD/DC) resolves it. Fall back to
        # database_code only for legacy rows without a cache_id.
        sf_catalog = options.cache_id or options.database_code
        duckdb_file_path = resolve_duckdb_file_path(
            sf_catalog, get_duckdb_data_folder(logger)
        )
        copy_params.target_database = sf_catalog
        # A Snowflake source holds CDM data only; a results schema (e.g. CDM_results) has no
        # source counterpart — results are written cache-side by DQD/DC. When the source
        # schema is absent (the results-cache pass), create the empty schema in the cache and
        # skip the copy; Snowflake raises on SHOW TABLES for a missing schema rather than
        # returning an empty list. Case-insensitive match: Snowflake folds identifiers.
        existing_schemas = [s.lower() for s in dbdao.get_schema_names()]
        source_schema_exists = copy_params.source_schema.lower() in existing_schemas
        with duckdb.connect(duckdb_file_path) as file_conn:
            load_extensions(write_conn=file_conn, dialect=dbdao.dialect, trex_sql=False)
            create_schema_if_not_exists(file_conn, copy_params, logger)
            if source_schema_exists:
                attach_to_source_db(dbdao, file_conn, copy_params.source_database)
                with stage(logger, StageName.SCHEMA_TOTAL, schema=copy_params.target_schema):
                    create_schema_tables(file_conn, dbdao, copy_params, logger)
                normalize_columns_to_lowercase(file_conn, copy_params, logger)
                create_fts_index(file_conn, copy_params, logger)
            else:
                logger.info(
                    f"Source schema '{copy_params.source_schema}' not found on the Snowflake "
                    "source; created empty schema in cache and skipped table copy "
                    "(results schema has no source counterpart)."
                )
    elif not options.use_trex_connection:
        logger.info(f"Connecting to Cache file directly at '{duckdb_file_path}'...")
        with duckdb.connect(duckdb_file_path) as file_conn:
            load_extensions(write_conn=file_conn, dialect=dbdao.dialect, trex_sql=False)
            attach_to_source_db(dbdao, file_conn, copy_params.source_database)
            duckdb_file_exists = check_if_file_exists(duckdb_file_path)
            if not duckdb_file_exists:
                logger.info(f"Cache file does not exist. Copying all schemas from '{options.database_code}'.")
                copy_all_schemas(duckdb_file_path, dbdao, copy_params)
    else:
        logger.info("Using TREX SQL connection to cache")
        # create_schema_tables_task and copy_table_task carry a concurrency-limited
        # tag (limit 1). A task killed outright (OOM, SIGKILL, Docker daemon restart)
        # never transitions out of RUNNING, so nothing ever releases its slot and every
        # later run parks forever. Reconcile before touching either tag.
        with stage(logger, StageName.FLOW_TOTAL, schema=copy_params.target_schema):
            with stage(logger, StageName.SLOT_RECONCILE):
                reconcile_stale_concurrency_slots(
                    ["flow-level-concurrency", "table-level-concurrency"],
                    int(Variable.get("cache_concurrency_slot_stale_after_seconds", default="21600")),
                    logger,
                )
            with stage(logger, StageName.SCHEMA_SETUP, schema=copy_params.target_schema):
                create_schema_if_not_exists_task(options.use_trex_connection, copy_params, duckdb_file_path, dbdao.dialect)
            create_schema_tables_task(options.use_trex_connection, dbdao, copy_params, duckdb_file_path)
            create_fts_index_task(options.use_trex_connection, copy_params, duckdb_file_path)


@task(log_prints=True, task_run_name="copy_all_schemas_from_{read_conn.database_code}", cache_policy=NONE)
def copy_all_schemas(duckdb_file_path: str, read_conn: Any, copy_params: CopyParameters):
    logger = get_run_logger()
    logger.info(f"Starting schema copy for database '{read_conn.database_code}'...")
    schemas_to_copy = sorted(read_conn.get_schema_names())
    logger.info(f"Found {len(schemas_to_copy)} schemas: {schemas_to_copy}")

    failed_schemas = []

    for idx, schema in enumerate(schemas_to_copy, start=1):
        logger.info(f"[{idx}/{len(schemas_to_copy)}] Copying schema '{schema}'...")
        try:
            create_schema_if_not_exists_task(False, copy_params, duckdb_file_path)
            create_schema_tables_task(False, read_conn, copy_params, duckdb_file_path)
        except Exception as e:
            logger.error(f"Failed to copy schema '{schema}': {e}")
            logger.error(traceback.format_exc())
            failed_schemas.append(schema)
            continue

        try:
            create_fts_index_task(False, copy_params, duckdb_file_path)
        except Exception as e:
            logger.error(f"Failed to create FTS index for schema '{schema}': {e}")
            logger.error(traceback.format_exc())
            failed_schemas.append(schema)

    total = len(schemas_to_copy)
    success = total - len(failed_schemas)
    logger.info(f"Finished copying schemas: Total={total}, Successful={success}, Failed={len(failed_schemas)}")
    if failed_schemas:
        logger.error(f"Schemas failed: {', '.join(failed_schemas)}")


@flow(log_prints=True)
def create_cdw_validation_config_plugin(options: CreateCDWValidationConfig):
    logger = get_run_logger()

    database_code = options.database_code
    schema_to_copy = options.schema_name
    cache_id = options.cacheId

    cdw_db = "cdw_config_svc_validation_schema"

    dbdao = DBDao(database_code=database_code, cache_id=cache_id)

    check_supported_dialects(dbdao.dialect)

    if dbdao.dialect == SupportedDatabaseDialects.BIGQUERY.value:
        # Load Google service account credentials for BigQuery access.
        load_service_account_credentials()

    copy_params = CopyParameters(
        source_database=f"{database_code}__srcdb",
        target_database=cdw_db,
        source_schema=schema_to_copy,
        target_schema=schema_to_copy,
        table_filter=None,
        timestamp_filter=None,
        patient_filter=None,
        fts_tables=[],
        limit_statement="LIMIT 0",  # Limit 0 only applied to CDW config
        chunk_size=None,
        fresh_copy=False,
        dry_run=False
    )

    duckdb_file_path = resolve_duckdb_file_path(
        options.database_code, get_duckdb_data_folder(logger)
    )

    if not options.use_trex_connection:
         # Creates file if it does not exist
        with duckdb.connect(duckdb_file_path) as file_conn:
            load_extensions(write_conn=file_conn, dialect=dbdao.dialect, trex_sql=False)

            attach_to_source_db(dbdao, file_conn, copy_params.source_database)

    logger.info(
        f"Creating cdw cache for '{schema_to_copy}' schema in '{database_code}'"
    )

    create_schema_if_not_exists_task(options.use_trex_connection, copy_params, duckdb_file_path, dbdao.dialect)

    create_schema_tables_task(options.use_trex_connection, dbdao, copy_params, duckdb_file_path)

    create_fts_index_task(options.use_trex_connection, copy_params, duckdb_file_path)


@task(log_prints=True, task_run_name="attach_to_source_db_{read_conn.database_code}", cache_policy=NONE)
def attach_to_source_db(read_conn: any, write_conn: any, database_name: str):
    logger = get_run_logger()
    logger.info(f"Attaching to source database '{read_conn.database_code}' as '{database_name}'...")

    read_credentials = read_conn.tenant_configs

    match read_conn.dialect:
        case SupportedDatabaseDialects.POSTGRES.value:
            attach_query = f"ATTACH 'dbname={read_credentials.databaseName} user={read_credentials.readUser} password={read_credentials.readPassword.get_secret_value()} host={read_credentials.host} port={read_credentials.port}' AS {database_name} (TYPE postgres, READ_ONLY);"
        case SupportedDatabaseDialects.BIGQUERY.value:
            attach_query = f"ATTACH 'project={read_credentials.host}' AS {database_name} (TYPE bigquery, READ_ONLY);"
        case SupportedDatabaseDialects.SNOWFLAKE.value:
            # AUTH_TYPE 'key_pair' is required by the community snowflake extension for
            # key-pair auth (matches the trex attach layer). The Snowflake user is the
            # Admin credential username; the PEM private key travels in db_extra
            # (read_credentials.privateKey), mirroring BigQuery's service-account key —
            # a PEM is too long for the RSA-encrypted credential store.
            # host carries the account identifier. Optional clauses are only emitted when
            # set. Single quotes are escaped to keep the SECRET SQL well-formed.
            def _sf_q(value):
                return str(value).replace("'", "''")

            secret_parts = [
                "TYPE snowflake",
                f"ACCOUNT '{_sf_q(read_credentials.host)}'",
                f"USER '{_sf_q(read_credentials.adminUser)}'",
                "AUTH_TYPE 'key_pair'",
                f"PRIVATE_KEY '{_sf_q(read_credentials.privateKey.get_secret_value())}'",
                f"DATABASE '{_sf_q(read_credentials.databaseName)}'",
            ]
            if read_credentials.privateKeyPassphrase:
                secret_parts.append(
                    f"PRIVATE_KEY_PASSPHRASE '{_sf_q(read_credentials.privateKeyPassphrase.get_secret_value())}'"
                )
            if read_credentials.warehouse:
                secret_parts.append(f"WAREHOUSE '{_sf_q(read_credentials.warehouse)}'")
            if read_credentials.snowflakeSchema:
                secret_parts.append(f"SCHEMA '{_sf_q(read_credentials.snowflakeSchema)}'")
            if read_credentials.role:
                secret_parts.append(f"ROLE '{_sf_q(read_credentials.role)}'")
            execute_statement(
                write_conn,
                f"CREATE OR REPLACE SECRET {database_name}_secret ({', '.join(secret_parts)})",
            )
            attach_query = f"ATTACH '' AS {database_name} (TYPE snowflake, SECRET {database_name}_secret, READ_ONLY);"
        case _:
            raise ValueError(f"Unsupported dialect: {read_conn.dialect}")

    execute_statement(write_conn, attach_query)

    logger.info(f"Successfully attached to source database '{read_conn.database_code}' as '{database_name}'!")


@task(log_prints=True, task_run_name="load_extensions_{dialect}", cache_policy=NONE)
def load_extensions(write_conn: any, dialect: str, trex_sql: bool = True):
    """
    Loads the necessary extensions based on the dialect and whether Trex SQL is used.
    """
    logger = get_run_logger()

    logger.info(f"Loading extensions for dialect: {dialect}")

    if trex_sql:
        match dialect:
            case SupportedDatabaseDialects.POSTGRES.value:
                logger.debug("Loading Postgres extensions for Trex SQL.")
                execute_statement(write_conn, "LOAD postgres;")
                logger.debug("Postgres extensions loaded successfully.")

            case SupportedDatabaseDialects.BIGQUERY.value:
                logger.debug("Installing and loading BigQuery extensions for Trex SQL.")
                execute_statement(write_conn, "INSTALL bigquery FROM community;")
                execute_statement(write_conn, "LOAD bigquery;")
                logger.debug("BigQuery extensions loaded successfully.")
            case SupportedDatabaseDialects.SNOWFLAKE.value:
                logger.debug("Installing and loading Snowflake extensions for Trex SQL.")
                execute_statement(write_conn, "INSTALL snowflake FROM community;")
                execute_statement(write_conn, "LOAD snowflake;")
                logger.debug("Snowflake extensions loaded successfully.")
            case _:
                raise ValueError(f"Scan extension not supported for dialect: {dialect}")
    else:
        match dialect:
            case SupportedDatabaseDialects.POSTGRES.value:
                # Load postgres scan extensions offline
                logger.debug("Loading Postgres scan extension.")
                postgres_scan_extension_path = (
                    f"{DUCKDB_EXTENSIONS_FILEPATH}/postgres_scanner.duckdb_extension"
                )
                write_conn.load_extension(postgres_scan_extension_path)
                logger.debug("Postgres scan extension loaded successfully.")

            case SupportedDatabaseDialects.BIGQUERY.value:
                logger.debug("Installing and loading BigQuery scan extension.")
                # Todo: Requires internet connection
                write_conn.install_extension("bigquery", repository="community")
                write_conn.load_extension("bigquery")
                logger.debug("BigQuery scan extension loaded successfully.")
            case SupportedDatabaseDialects.SNOWFLAKE.value:
                logger.debug("Installing and loading Snowflake scan extension.")
                # Todo: Requires internet connection (community extension)
                write_conn.install_extension("snowflake", repository="community")
                write_conn.load_extension("snowflake")
                logger.debug("Snowflake scan extension loaded successfully.")
            case _:
                raise ValueError(f"Scan extension not supported for dialect: {dialect}")

    # Load FTS extension
    logger.debug(f"Loading FTS extension {'for Trex SQL' if trex_sql else ''}.")
    if trex_sql:
        execute_statement(write_conn, "INSTALL fts;")
        execute_statement(write_conn, "LOAD fts;")
    else:
        fts_extension_path = f"{DUCKDB_EXTENSIONS_FILEPATH}/fts.duckdb_extension"
        write_conn.load_extension(fts_extension_path)
        logger.debug("FTS extension loaded successfully.")

    logger.info("All extensions loaded successfully.")
