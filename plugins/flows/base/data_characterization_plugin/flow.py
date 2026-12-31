import os
import json
import traceback

from string import Template
from functools import partial
from contextlib import nullcontext

from rpy2 import robjects
from rpy2.rinterface_lib.embedded import RRuntimeError

from prefect import runtime
from prefect import flow, task
from prefect.states import Cancelled
from prefect.variables import Variable
from prefect.logging import get_run_logger
from prefect.artifacts import create_markdown_artifact

from .utils import *
from .types import DCOptionsType, DCUploadOptionsType, AchillesParams
from .upload import (
    ACHILLES_TABLES,
    UploadCancelled,
    check_token_lasts,
    copy_table,
    downloaded_files,
    find_vocabulary,
    last_chance_to_cancel,
    load_achilles_tables,
    publish_results,
    save_used_vocabulary,
    staging_schema,
    wait_for_earlier_loads,
)
from .output import achilles_output, prune_failed_output, retain_output

from _shared_flow_utils.api.WebAPI import WebAPI
from _shared_flow_utils.api.PortalServerAPI import PortalServerAPI
from _shared_flow_utils.api.SupabaseStorageAPI import SupabaseStorageAPI
from _shared_flow_utils.api.PrefectAPI import preload_auth_tokens
from _shared_flow_utils.dao.DBDao import DBDao
from _shared_flow_utils.create_dataset_tasks import *
from _shared_flow_utils.types import UserType, SupportedDatabaseDialects
from _shared_flow_utils.rutils import set_trex_env_var, convert_to_int_vector
from _shared_flow_utils.dao.trexdao import TrexDao

os.environ["plugin_name"] = "data_characterization_plugin"


@flow(log_prints=True)
def data_characterization_plugin(options: DCOptionsType | DCUploadOptionsType):
    logger = get_run_logger()
    logger.info(f"Flow parameters received: {options.json()}")

    if isinstance(options, DCUploadOptionsType):
        try:
            load_uploaded_results(options, runtime.flow_run.id, logger)
        except UploadCancelled as e:
            return Cancelled(message=str(e))
        return

    threads = int(Variable.get("achilles_thread_count", 1))
    logger.info(f"Using {threads} threads for Achilles execution")

    exclude_analysis_ids = Variable.get(
        "exclude_analysis_ids", ""
    )  # comma separated values in a string
    logger.info(f"These analysis IDs will be excluded from Achilles run: {exclude_analysis_ids}")

    flow_run_id = runtime.flow_run.id
    # The first API call (the WebAPI cache clear) comes after Achilles, which
    # can outlast the 5 minutes the token input is kept (#3815).
    preload_auth_tokens(flow_run_id)

    # Resolve the real source dialect (dialect=None infers it from the dataset's
    # database). HANA datasets are served through trex pgwire's HANA passthrough, so
    # we keep use_trex_connection and only shape the cdm_source SQL for HANA (2-part,
    # no DuckDB catalog prefix).
    is_hana = (
        DBDao(
            dialect=None,
            database_code=options.databaseCode,
            cache_id=options.cacheId,
        ).dialect
        == SupportedDatabaseDialects.HANA
    )

    dbdao = DBDao(
        dialect=SupportedDatabaseDialects.TREX if options.use_trex_connection else None,
        database_code=options.databaseCode,
        cache_id=options.cacheId if options.use_trex_connection else options.datasetId,  # Use datasetId for non-TREX connections to retrieve PA and CDM configs
    )
    # The TrexDao reports dialect 'trex' (it connects to pgwire), so it can't tell the
    # underlying source is HANA. Tag it so schema/table introspection and DROPs use
    # HANA-aware SQL (SYS.* catalogs, upper-case identifiers) instead of DuckDB's.
    dbdao.is_hana = is_hana
    use_trex_connection = options.use_trex_connection
    # A webapi dataset's results schema holds WebAPI's cohorts, also in the cache
    # (databricks): DC drops only its own tables there, never the schema.
    owns_results_schema = use_trex_connection and not options.webapiSourceKey

    cdm_source = get_cdm_source(
        dbdao,
        schema=options.schemaName,
        use_trex_connection=options.use_trex_connection,
        is_hana=is_hana,
    )

    r_connection_string = dbdao.get_r_database_connector_connection_string(
        user_type=UserType.ADMIN_USER, release_date=options.releaseDate
    )

    db_driver_string = dbdao.set_db_driver_env()

    # Create Achilles parameters from DCOptions
    achilles_params = AchillesParams(
        **options.model_dump(),
        numThreads=threads,
        setDBDriverEnv=db_driver_string,
        connectionDetails=r_connection_string,
        excludeAnalysisIds=exclude_analysis_ids,
        use_trex_connection=use_trex_connection,
        is_hana=is_hana,
    )
    # Resolve to absolute path so R uses the same directory regardless of its working directory
    achilles_params.outputFolder = os.path.abspath(achilles_params.outputFolder)
    os.makedirs(achilles_params.outputFolder, exist_ok=True)
    prune_failed_output(achilles_params.outputFolder, logger)
    # Direct-BigQuery runs need SqlRender temp-table emulation (BQ has no temp
    # tables); emulate into the results schema.
    if not use_trex_connection and dbdao.dialect in (
        SupportedDatabaseDialects.BIGQUERY,
        SupportedDatabaseDialects.DATABRICKS,
    ):
        achilles_params.tempEmulationSchema = achilles_params.resultsSchema
    # For TREX connections, set vocabSchemaName to schemaName
    if not is_hana and use_trex_connection:
        # Qualify reads against the cache catalog; resultsSchema stays unprefixed so dbdao.create_schema doesn't quote "catalog.schema" as one literal.
        catalog = options.cacheId or options.databaseCode
        achilles_params.schemaName = f"{catalog}.{options.schemaName}"
        achilles_params.vocabSchemaName = achilles_params.schemaName

    if not use_trex_connection:
        logger.info(
            f"Source-connection run: results schema '{achilles_params.resultsSchema}' is the "
            "dataset's registered WebAPI Results schema. Drop-schema-on-failure hooks are "
            "DISABLED and only DC-owned tables are cleared."
        )

    dc_schema = create_results_schema(
        achilles_params.resultsSchema,
        achilles_params.vocabSchemaName,
        dbdao,
        logger,
        is_hana=is_hana,
        use_trex_connection=use_trex_connection,
        owns_results_schema=owns_results_schema,
    )

    if not is_hana and use_trex_connection:
        if hasattr(dbdao, "clear_pg_cache"):
            dbdao.clear_pg_cache()

    if dc_schema:
        # A fresh attempt directory prevents previous failures (including retries of
        # the same flow run) from being mistaken for errors from this invocation.
        with achilles_output(achilles_params.outputFolder, str(flow_run_id), logger) as output_attempt:
            output_folder = output_attempt.path
            achilles_params.outputFolder = output_folder
            logger.info(f"Achilles output directory: {output_folder}")
            execute_achilles_wo = with_drop_schema_on_failure(
                execute_achilles, dbdao, achilles_params.resultsSchema, owns_results_schema
            )

            partial_failure = execute_achilles_wo(achilles_params, flow_run_id)

            if options.executeConceptRecordCount:
                execute_concept_record_count_wo = with_drop_schema_on_failure(
                    execute_concept_record_count,
                    dbdao,
                    achilles_params.resultsSchema,
                    owns_results_schema,
                )
                execute_concept_record_count_wo(
                    achilles_params.resultsSchema,
                    achilles_params.vocabSchemaName,
                    dbdao,
                    logger,
                    is_hana,
                )
            else:
                logger.warning(
                    "Skipping concept record count step (executeConceptRecordCount="
                    f"{options.executeConceptRecordCount!r}): achilles_result_concept_count "
                    "will NOT be created, so conceptRecordCount queries return empty for "
                    f"results schema '{achilles_params.resultsSchema}'."
                )

            if not use_trex_connection:
                # No drop-schema hook here by construction: this branch only runs in
                # source-connection mode, where the results schema is the customer's live
                # WebAPI Results schema.
                execute_export_to_ares_wo = with_drop_schema_on_failure(
                    execute_export_to_ares,
                    dbdao,
                    achilles_params.resultsSchema,
                    owns_results_schema,
                )

                if not execute_export_to_ares_wo(achilles_params, cdm_source):
                    retain_output(output_attempt, logger)

                invalidate_trex_source_cache(options, dbdao.dialect, logger)

            # Outside the source-connection branch: a webapi dataset's run through
            # trex rewrites the same results schema, and Atlas would keep serving
            # the reports WebAPI cached before it.
            clear_webapi_results_cache(options, flow_run_id, logger)

            # Partial results were kept above; mark the flow failed without dropping them.
            if partial_failure:
                raise RuntimeError(
                    f"Data characterization for flow run {flow_run_id} completed with failed analyses; "
                    f"partial results kept in schema '{achilles_params.resultsSchema}'. "
                    f"Failed analysis IDs: \"{partial_failure}\""
                )


def load_uploaded_results(options: DCUploadOptionsType, flow_run_id: str, logger):
    # A dataset without a CDM has no database, only its cache.
    dbdao = TrexDao(database_code="", cache_id=options.cacheId)
    schema = options.resultsSchema
    upload = options.upload

    # Everything is in here, so that the stored files are also deleted when a step fails.
    with (
        downloaded_files(SupabaseStorageAPI(), upload.nodeId, upload.files, logger)
        if upload else nullcontext()
    ) as folder:
        preload_auth_tokens(flow_run_id)
        wait_for_earlier_loads(flow_run_id, options.datasetId, logger)
        # Before the load, so that a missing vocabulary is found early.
        vocab_schema = find_vocabulary(
            dbdao, [options.vocabSchemaName, *options.fallbackVocabSchemas], logger
        )
        save_used_vocabulary(flow_run_id, vocab_schema)
        if not dbdao.check_schema_exists(schema):
            create_schema_task(dbdao, schema)

        with staging_schema(dbdao, schema, flow_run_id) as staging:
            if upload:
                load_uploaded_tables(dbdao, staging, folder, upload.tables)
            else:  # only the vocabulary has changed
                for table in ACHILLES_TABLES:
                    copy_table(dbdao, schema, staging, table)
            # Not owned, so that it keeps the tables from above.
            create_results_schema(
                staging,
                vocab_schema,
                dbdao,
                logger,
                use_trex_connection=True,
                owns_results_schema=False,
            )
            execute_concept_record_count(staging, vocab_schema, dbdao, logger)
            check_token_lasts()
            last_chance_to_cancel(flow_run_id)
            PortalServerAPI().register_uploaded_dc_results(options.datasetId, vocab_schema)
            publish_results(dbdao, staging, schema)
    clear_webapi_results_cache(options, flow_run_id, logger)


@task(log_prints=True, task_run_name="load_uploaded_tables_{schema}")
def load_uploaded_tables(dbdao, schema: str, folder: str, tables: dict):
    load_achilles_tables(dbdao, schema, folder, tables, get_run_logger())


def clear_webapi_results_cache(options: DCOptionsType | DCUploadOptionsType, flow_run_id: str, logger):
    """
    Drop the CDM results reports WebAPI cached for this dataset's source.

    WebAPI caches each report (dashboard, person, data density, treemaps, ...) in
    `webapi.achilles_cache` on first request and never expires it, so Atlas keeps
    serving whatever was computed before this run - typically empty reports from
    before the achilles tables held anything. Clearing them makes the results this
    run just wrote the ones Atlas shows.

    Like the trex cache invalidation, a failure here costs the reader fresh reports
    but not the run, so it is logged rather than raised: the cache can also be
    cleared from Atlas (Configuration -> Data sources -> Refresh cache).
    """
    source_key = webapi_cache_source_key(
        options.use_trex_connection, options.datasetId, options.webapiSourceKey
    )
    if source_key is None:
        return
    try:
        WebAPI(flow_run_id).clear_cdmresults_cache(
            cdmresults_clear_cache_path(source_key)
        )
        logger.info(f"Cleared the WebAPI cdm results cache for source '{source_key}'")
    except Exception as e:
        logger.warning(
            f"Could not clear the WebAPI cdm results cache for source '{source_key}': {e}. "
            "Atlas may keep showing the reports cached before this run until the cache is "
            "cleared from Configuration -> Data sources -> Refresh cache."
        )


def invalidate_trex_source_cache(options: DCOptionsType, dialect: str, logger):
    """
    A source-connection run rewrites the achilles tables straight on the source
    database. trex reads them back through its DuckDB ATTACH of that source, which
    caches the remote catalog, so it can otherwise keep resolving the table versions
    this run dropped. A stale cache only costs the reader correct results, never the
    run itself — so a failure here is logged, not raised.
    """
    clear_sql = {
        SupportedDatabaseDialects.BIGQUERY: "CALL bigquery_clear_cache()",
        SupportedDatabaseDialects.DATABRICKS: "CALL databricks_clear_cache()",
    }.get(dialect, "CALL postgres_clear_cache()")
    try:
        TrexDao(
            database_code=options.databaseCode, cache_id=options.cacheId
        ).execute_sql(clear_sql)
        logger.info(f"Invalidated the trex source catalog cache via {clear_sql}")
    except Exception as e:
        logger.warning(
            f"Could not invalidate the trex source catalog cache ({clear_sql}): {e}. "
            "Data characterization results may read stale until trex re-attaches."
        )


def with_drop_schema_on_failure(task_obj, dbdao, results_schema: str, use_trex_connection: bool):
    """
    Attach the DROP SCHEMA CASCADE failure hook, but ONLY for legacy trex runs.

    Legacy runs create a throwaway per-run results schema, so dropping it on failure
    is the correct cleanup. Source-connection runs write into the dataset's registered
    WebAPI Results daimon schema — a live customer schema holding Atlas artifacts —
    so a failed task must never drop it.
    """
    if not use_trex_connection:
        return task_obj
    return task_obj.with_options(
        on_failure=[
            partial(drop_schema_hook, **dict(dbdao=dbdao, schema=results_schema))
        ]
    )


def create_results_schema(
    results_schema: str,
    vocab_schema: str,
    dbdao,
    logger,
    is_hana: bool = False,
    use_trex_connection: bool = True,
    owns_results_schema: bool = True,
):
    try:
        # create results schema
        existing_schema = dbdao.check_schema_exists(results_schema)

        if existing_schema:
            logger.warning(
                f"Results schema '{results_schema}' already exists. This will drop existing achilles tables."
            )
            drop_existing_achilles_tables(results_schema, dbdao, owns_results_schema)
        else:
            create_schema_task(dbdao, results_schema)

        # create result tables
        schema_params = {
            "DATA_CHARACTERIZATION_SCHEMA": results_schema,
            "VOCAB_SCHEMA": vocab_schema,
        }

        for k, v in schema_params.items():
            if not is_safe_schema_name(v):
                raise ValueError(f"Unsafe schema name: {v}")

        # HANA datasets run through the trex pgwire passthrough (dbdao.dialect == 'trex'),
        # but the passthrough ships literal SQL to HANA — so we must use the HANA-dialect
        # DDL (valid HANA syntax: plain CREATE TABLE, no DuckDB 'IF NOT EXISTS').
        # .value because dbdao.dialect is a plain string; an Enum member would interpolate
        # as "SupportedDatabaseDialects.HANA" (Py3.11+), breaking the migration path.
        sql_dialect = SupportedDatabaseDialects.HANA.value if is_hana else dbdao.dialect
        migration_script_filepath = f"flows/{os.environ.get('plugin_name')}/db/migrations/{sql_dialect}/concept_hierarchy.sql"

        with open(migration_script_filepath, "r") as f:
            sql_template = Template(f.read())

        # Use safe_substitute because of 'US$' in sql script
        sql_script = sql_template.safe_substitute(schema_params)

        create_tables_wo = with_drop_schema_on_failure(
            create_results_tables, dbdao, results_schema, owns_results_schema
        )

        create_tables_wo(sql_script, dbdao)

        # task
        if dbdao.dialect == SupportedDatabaseDialects.HANA:
            enable_audit_policies_wo = with_drop_schema_on_failure(
                enable_and_create_audit_policies_task,
                dbdao,
                results_schema,
                owns_results_schema,
            )

            enable_audit_policies_wo(dbdao, results_schema)

        if use_trex_connection:
            create_and_assign_roles_wo = with_drop_schema_on_failure(
                create_and_assign_roles_task, dbdao, results_schema, owns_results_schema
            )

            create_and_assign_roles_wo(dbdao, results_schema)
        else:
            # Source-connection mode targets the customer's own database; DC must not
            # create roles/users there or grant on their live Results schema.
            logger.info(
                "Skipping create_and_assign_roles for source-connection run: "
                f"'{results_schema}' is a customer-managed WebAPI Results schema "
                f"(dialect={dbdao.dialect})."
            )

        logger.info(
            f"Data Characterization results schema '{results_schema}' successfully created!"
        )

    except Exception as e:
        logger.error(f"create_results_schema failed for '{results_schema}': {e}")
        logger.error(traceback.format_exc())
        raise
    else:
        return True


def execute_sql_script(sql_script: str, dbdao):
    logger = get_run_logger()
    if dbdao.dialect == SupportedDatabaseDialects.TREX:
        try:
            dbdao.execute_sql(sql_script)
        except Exception as e:
            logger.error(f"execute_sql_script (trex/pgwire) failed: {e}")
            logger.error(f"Failing script (first 1000 chars): {sql_script.strip()[:1000]}")
            raise
    else:
        def is_ignorable_error(e: Exception) -> bool:
            # The results-schema DDL is idempotent for postgres (CREATE TABLE IF
            # NOT EXISTS) but not for HANA, which has no such syntax. A
            # source-connection run writes into an existing results schema whose
            # Atlas-owned tables are deliberately kept by tables_to_drop(), so
            # re-creating them raises HANA 288 (table) or 289 (index) and aborts
            # the whole flow. The script is pure DDL and the DC-owned tables were dropped a step
            # earlier, so an already-present object is safe to skip.
            message = str(e).lower()
            if dbdao.dialect == SupportedDatabaseDialects.HANA and (
                "index already exists" in message
                or "cannot use duplicate table name" in message
                or "cannot use duplicate index name" in message
            ):
                logger.debug(f"Ignoring existing-object error: {e}")
                return True
            return False

        try:
            run_sql_statements(dbdao.engine, sql_script, is_ignorable_error)
        except Exception as e:
            logger.error(f"SQL statement failed ({dbdao.dialect}): {e}")
            raise


@task(log_prints=True)
def create_results_tables(sql_script: str, dbdao):
    execute_sql_script(sql_script, dbdao)


@task(log_prints=True, task_run_name="execute_achilles_{achilles_params.schemaName}")
def execute_achilles(achilles_params: AchillesParams, flow_run_id: str):
    logger = get_run_logger()

    set_trex_env_string = set_trex_env_var(achilles_params.use_trex_connection)

    logger.debug(f"set_trex_env_string is {set_trex_env_string}")

    failed_analysis_ids = []

    def log_achilles_diagnostics() -> str | None:
        """Log the per-analysis SQL errors and log tail, and return the grouped details for the artifact."""
        analysis_error_details = get_analysis_error_details(achilles_params.outputFolder)
        if analysis_error_details:
            logger.error(f"Achilles analysis error details:\n{analysis_error_details}")
        log_tail = get_achilles_log_tail(achilles_params.outputFolder)
        if log_tail:
            logger.error(f"Achilles execution log (log_achilles.txt) tail:\n{log_tail}")
        return analysis_error_details

    try:
        logger.info(
            f"Running Achilles::achilles on thread count: {achilles_params.numThreads}"
        )

        if achilles_params.use_trex_connection:
            memory_limit = Variable.get("duckdb_memory_limit", "")
            if memory_limit:
                trex_dao = TrexDao(database_code=achilles_params.databaseCode, cache_id=achilles_params.cacheId)
                trex_dao.execute_sql(f"SET memory_limit = '{memory_limit}'")
                logger.info(f"Set DuckDB memory_limit to {memory_limit}")

        r_script_path = os.path.join(os.path.dirname(__file__), "execute_achilles.R")

        os.makedirs(achilles_params.outputFolder, exist_ok=True)

        def run_achilles(output_folder: str, exclude_analysis_ids: str):
            with robjects.conversion.localconverter(robjects.default_converter):
                robjects.r(f"source('{r_script_path}')")
                r_execute_achilles = robjects.r["execute_achilles"]
                r_execute_achilles(
                    set_trex_env_string=set_trex_env_string,
                    setDBDriverEnv=achilles_params.setDBDriverEnv,
                    connectionDetailsString=achilles_params.connectionDetails,
                    cdmVersion=achilles_params.cdmVersionNumber,
                    cdmDatabaseSchema=achilles_params.schemaName,
                    vocabDatabaseSchema=achilles_params.vocabSchemaName,
                    createTable=achilles_params.createTable,
                    resultsDatabaseSchema=achilles_params.resultsSchema,
                    outputFolder=output_folder,
                    sqlOnly=achilles_params.sqlOnly,
                    numThreads=achilles_params.numThreads,
                    verboseMode=achilles_params.verboseMode,
                    excludeAnalysisIds=convert_to_int_vector(exclude_analysis_ids),
                    createIndices=achilles_params.createIndices,
                    # The cache catalog only exists on the trex connection; a direct source
                    # connection rejects `USE`.
                    cacheId=(achilles_params.cacheId or "") if achilles_params.use_trex_connection else "",
                    # Render HANA-dialect SQL while keeping the postgres/pgwire JDBC driver:
                    # the R side overrides the connection's `dbms` attribute to this value.
                    translateDialect="hana" if achilles_params.is_hana else "",
                    tempEmulationSchema=achilles_params.tempEmulationSchema,
                )

        run_achilles(achilles_params.outputFolder, achilles_params.excludeAnalysisIds)

        # Task might succeed if there are failed analyses so need to check for error report or failed analyses inside output folder
        error_message = get_error_message(
            "errorReportR.txt", achilles_params.outputFolder
        )

        failed_analysis_ids = get_failed_analysis_ids(achilles_params.outputFolder)

        if error_message:
            raise RuntimeError(
                f"Achilles run failed: error report exists for flow run {flow_run_id}"
            )

        # Partial failure: keep the results Achilles did produce; the caller marks the flow failed.
        if failed_analysis_ids:
            failed_analysis_ids_str = failed_analysis_ids_to_str(failed_analysis_ids)
            analysis_error_details = log_achilles_diagnostics()

            # Achilles merges the scratch table of every planned analysis, so one
            # failed analysis aborts the merge and no results table is written.
            # Rerun without the failed analyses to get the tables for the rest.
            retry_output_folder = os.path.join(achilles_params.outputFolder, "retry")
            os.makedirs(retry_output_folder, exist_ok=True)
            logger.warning(
                f"Achilles analyses failed: \"{failed_analysis_ids_str}\". "
                "Rerunning Achilles without them to build the results tables."
            )
            run_achilles(
                retry_output_folder,
                exclude_failed_analysis_ids(achilles_params.excludeAnalysisIds, failed_analysis_ids),
            )
            if get_error_message("errorReportR.txt", retry_output_folder):
                raise RuntimeError(
                    f"Achilles rerun failed: error report exists for flow run {flow_run_id}"
                )
            retry_failed_analysis_ids = get_failed_analysis_ids(retry_output_folder)
            if retry_failed_analysis_ids:
                raise RuntimeError(
                    f"Achilles rerun for flow run {flow_run_id} failed further analyses: "
                    f"\"{failed_analysis_ids_to_str(retry_failed_analysis_ids)}\""
                )
            logger.warning(
                f"Achilles completed without the failed analyses; keeping partial results in schema "
                f"'{achilles_params.resultsSchema}'. Failed analysis IDs: \"{failed_analysis_ids_str}\""
            )
            create_markdown_artifact(
                key="data-characterization-error",
                markdown=json.dumps(
                    {
                        "flow_run_id": flow_run_id,
                        "result": {},
                        "error": True,
                        "error_message": "Some Achilles analyses failed; partial results retained.",
                        "failed_analysis_ids": failed_analysis_ids_str,
                        "analysis_error_details": analysis_error_details or "",
                    }
                ),
            )
            return failed_analysis_ids_str


    except RRuntimeError as e:
        logger.error(f"RRuntimeError from Achilles: {e}")

        error_file_name = "errorReportR.txt"

        error_message = (
            get_error_message(error_file_name, achilles_params.outputFolder)
            or f"{error_file_name} does not exist at {achilles_params.outputFolder}."
        )

        logger.error(f"Error message from Achilles run: {error_message}")

        failed_analysis_ids = get_failed_analysis_ids(achilles_params.outputFolder)
        failed_analysis_ids_str = ""

        if failed_analysis_ids:
            failed_analysis_ids_str = failed_analysis_ids_to_str(failed_analysis_ids)
            logger.error(f"The following analysis IDs failed: \"{failed_analysis_ids_str}\"")

        analysis_error_details = log_achilles_diagnostics()

        error_result = {
            "flow_run_id": flow_run_id,
            "result": {},
            "error": True,
            "error_message": error_message,
            "failed_analysis_ids": failed_analysis_ids_str,
            "analysis_error_details": analysis_error_details or "",
        }

        create_markdown_artifact(
            key="data-characterization-error", markdown=json.dumps(error_result)
        )

        raise
    except Exception as e:
        logger.error(f"Unexpected error in Achilles run: {e}")

        analysis_error_details = log_achilles_diagnostics()

        error_result = {
            "flow_run_id": flow_run_id,
            "result": {},
            "error": True,
            "error_message": e.__str__(),
            "failed_analysis_ids": failed_analysis_ids_to_str(failed_analysis_ids) if failed_analysis_ids else "",
            "analysis_error_details": analysis_error_details or "",
        }

        create_markdown_artifact(
            key="data-characterization-error", markdown=json.dumps(error_result)
        )

        raise
    else:
        logger.info(
            f"Achilles run completed successfully for schema: {achilles_params.schemaName}"
        )


@task(log_prints=True, task_run_name="drop_existing_achilles_tables_{results_schema}")
def drop_existing_achilles_tables(results_schema: str, dbdao, use_trex_connection: bool = True):
    logger = get_run_logger()
    tables = tables_to_drop(use_trex_connection)

    if not use_trex_connection:
        logger.info(
            f"Source-connection run: limiting the pre-run cleanup of '{results_schema}' to "
            "DC-owned tables so Atlas artifacts (cohorts, IR analyses, pathways, heracles) "
            "in the live WebAPI Results schema are preserved."
        )

    logger.info(f"Dropping existing Achilles tables in schema '{results_schema}': {tables}")

    for table in tables:
        # Check if table exists
        if dbdao.check_table_exists(results_schema, table):
            logger.debug(
                f"Dropping existing Achilles table '{results_schema}.{table}'.."
            )
            dbdao.drop_table(results_schema, table, cascade=True)
            logger.info(
                f"Successfully dropped existing Achilles table '{results_schema}.{table}'"
            )


@task(log_prints=True, task_run_name="execute_achilles_{achilles_params.schemaName}")
def execute_export_to_ares(achilles_params: AchillesParams, cdm_source: str):
    logger = get_run_logger()
    logger.info("Running Achilles::exportToAres")

    set_trex_env_string = set_trex_env_var(achilles_params.use_trex_connection)

    r_script_path = os.path.join(os.path.dirname(__file__), "export_to_ares.R")
    try:
        with robjects.conversion.localconverter(robjects.default_converter):
            robjects.r(f"source('{r_script_path}')")

            r_export_to_ares = robjects.r["export_to_ares"]
            r_export_to_ares(
                set_trex_env_string=set_trex_env_string,
                setDBDriverEnv=achilles_params.setDBDriverEnv,
                connectionDetailsString=achilles_params.connectionDetails,
                cdmVersion=achilles_params.cdmVersionNumber,
                cdmDatabaseSchema=achilles_params.schemaName,
                vocabDatabaseSchema=achilles_params.vocabSchemaName,
                resultsDatabaseSchema=achilles_params.resultsSchema,
                outputPath=achilles_params.outputFolder,
            )

    except Exception as e:
        logger.error(f"execute_export_to_ares task failed: {e}")
        logger.error(traceback.format_exc())
        error_file_name = "errorReportSql.txt"

        # Resolving the ARES output path itself iterates the output dir and can throw
        # (e.g. when the per-source folder was never created because export failed
        # early). Guard it so the real failure isn't masked by a secondary error.
        try:
            ares_output_path = get_export_to_ares_output_path(
                achilles_params.outputFolder, cdm_source
            )
        except Exception as path_e:
            ares_output_path = achilles_params.outputFolder
            logger.error(
                f"Could not resolve ARES output path (cdm_source={cdm_source!r}): {path_e}"
            )

        error_message = (
            get_error_message(error_file_name, ares_output_path)
            or get_error_message(error_file_name, None)
            or f"{error_file_name} does not exist at {ares_output_path} or current working directory."
        )
        logger.error(f"ARES export error detail: {error_message}")

        # Surface the failure as an artifact so it's visible in the Prefect UI.
        # Non-fatal by design: the Achilles results schema is valid even when the
        # downstream ARES export fails, so we do NOT re-raise (which would trigger
        # the drop-schema hook and discard good results).
        create_markdown_artifact(
            key="export-to-ares-error",
            markdown=json.dumps(
                {
                    "error": True,
                    "schema": achilles_params.resultsSchema,
                    "exception": str(e),
                    "error_message": error_message,
                }
            ),
            description="Export to Ares FAILED (non-fatal; Achilles results retained)",
        )
        return False
    else:
        ares_output_path = get_export_to_ares_output_path(
            achilles_params.outputFolder, cdm_source
        )

        # Create an artifact to store the export result
        create_markdown_artifact(
            key="export-to-ares-result",
            markdown=json.dumps(get_export_to_ares_results_from_file(ares_output_path)),
            description=f"Export to Ares completed successfully for schema: {achilles_params.schemaName}",
        )
        logger.info(
            f"Export to Ares completed successfully for schema: {achilles_params.schemaName}"
        )
        return True


@task(log_prints=True)
def execute_concept_record_count(results_schema: str, vocab_schema: str, dbdao, logger, is_hana: bool = False):
    try:
        # concept count tables
        schema_params = {
            "DATA_CHARACTERIZATION_SCHEMA": results_schema,
            "VOCAB_SCHEMA": vocab_schema,
        }

        for k, v in schema_params.items():
            if not is_safe_schema_name(v):
                raise ValueError(f"Unsafe schema name: {v}")

        # HANA-via-trex: use the HANA-dialect SQL (no DuckDB 'IF EXISTS'/'CREATE TEMP TABLE').
        # .value because dbdao.dialect is a plain string; an Enum member would interpolate
        # as "SupportedDatabaseDialects.HANA" (Py3.11+), breaking the migration path.
        sql_dialect = SupportedDatabaseDialects.HANA.value if is_hana else dbdao.dialect
        migration_script_filepath = f"flows/{os.environ.get('plugin_name')}/db/migrations/{sql_dialect}/concept_record_count.sql"

        with open(migration_script_filepath, "r") as f:
            sql_template = Template(f.read())

        # Use safe_substitute because of 'US$' in sql script
        sql_script = sql_template.safe_substitute(schema_params)

        execute_sql_script(sql_script, dbdao)

        logger.info(f"Concept record counts successfully created!")

    except Exception as e:
        logger.error(
            f"execute_concept_record_count failed for '{results_schema}' "
            f"(dialect={dbdao.dialect}): {e}"
        )
        logger.error(traceback.format_exc())
        raise
    else:
        return True
