import traceback
from functools import partial
import json
import traceback as tb
from uuid import uuid4

from prefect import flow, task
from prefect.context import TaskRunContext, FlowRunContext, get_run_context
from prefect.variables import Variable
from prefect.artifacts import create_markdown_artifact

from .cancellation import ensure_flow_run_not_cancelled, FlowRunCancelledError
from .hooks import generate_nodes_flow_hook, execute_nodes_flow_hook, node_task_execution_hook
from .flowutils import get_node_list, get_incoming_edges, install_r_packages_from_lockfile, validate_token_study_code
from .nodes import generate_nodes_flow, execute_r_strategus, upload_strategus_results, drop_strategus_results_schema, get_strategus_node, getRCdmExecutionSettings, upload_results_from_storage, upload_results_to_api
from .result_naming import resolve_result_name
from _shared_flow_utils.logger.logger import Logger
from _shared_flow_utils.api.StrategusAnalysisAPI import StrategusAnalysisAPI


@flow(log_prints=True)
def strategus_plugin(json_graph, options):
    logger = Logger()

    # TODO: use prefect variable instead of hardcoding
    # lockfile_location = "/app/renv.lock"
    # install_r_packages_from_lockfile(lockfile_location)

    # Get parent flow run ID for auth token
    parent_flow_run_context = FlowRunContext.get()
    parent_flow_run_id = str(parent_flow_run_context.flow_run.dict().get("id")) if parent_flow_run_context else None

    if(options.get('mode', None) == 'kernel'):
        runStrategus(json_graph, options)
        return
    if(options.get('mode', None) == 'drop-results'):
        drop_strategus_results(options)
        return
    if(options.get('mode', None) == 'upload-results-from-storage'):
        # Pass parent flow run ID for auth
        options['parentFlowRunId'] = parent_flow_run_id
        upload_results_from_storage(options)
        return

    _options = options
    graph = json_graph
    graph["options"] = _options
    sorted_nodes = get_node_list(graph)  # array of nodes that is sorted
    logger.debug(f"Total number of nodes: {len(sorted_nodes)}")
    nodes_out = {}
    testmode = _options["test_mode"]
    trace_config = _options["trace_config"]
    tracemode = trace_config["trace_mode"]
    upload_results = _options.get('uploadResults', False)
    update_results_schema = _options.get('updateResultsSchema', upload_results)
    databaseCode = options.get('databaseCode', None)
    datasetId = options.get('datasetId', None)
    cacheId = options.get('cacheId', None)
    studyName = options.get("studyName", "")
    tokenStudyCode = options.get('tokenStudyCode', None)

    generate_nodes_flow_wo = generate_nodes_flow.with_options(
        on_completion=[
            partial(generate_nodes_flow_hook, **dict(graph=graph, sorted_nodes=sorted_nodes))],
        on_failure=[
            partial(generate_nodes_flow_hook, **dict(graph=graph, sorted_nodes=sorted_nodes))]
    )

    # generated_nodes { edges: {e1: {source: "", target: ""} }, nodes: { nodename: { id: "", type: "", ... } } }
    generated_nodes = generate_nodes_flow_wo(graph, sorted_nodes)  # flow

    logger.debug(f"Graph with nodes: {generated_nodes}")

    # Execute nodes
    execute_nodes_flow_wo = execute_nodes_flow.with_options(
        on_completion=[
            partial(execute_nodes_flow_hook, **dict(generated_nodes=generated_nodes, sorted_nodes=sorted_nodes, testmode=testmode))],
        on_failure=[
            partial(execute_nodes_flow_hook, **dict(generated_nodes=generated_nodes, sorted_nodes=sorted_nodes, testmode=testmode))]
    )

    n = execute_nodes_flow_wo(generated_nodes, sorted_nodes, testmode)  # flow

    study_analysis_result = None
    results_upload_error = None
    flow_run_cancelled = False
    try:
        study_analysis_result = execute_strategus_task(generated_nodes, n, options)
        logger.debug(f"Study analysis result: {study_analysis_result}")
        root_flow_run_context = FlowRunContext.get().flow_run.dict()
        flow_run_id = str(root_flow_run_context.get("id"))
        # A cancelled run must not drop the results schema or create any result
        ensure_flow_run_not_cancelled(flow_run_id, logger, f'/tmp/{flow_run_id}')
        # Create an artifact to store the nodes output
        create_markdown_artifact(
            key="strategus-analysis-specification",
            markdown=study_analysis_result.data
        )
        # updateResultsSchema option will drop the existing schema before uploading new results
        if(update_results_schema):
            results_db_settings = {
                'databaseCode': Variable.get('trex_strategus_results_db_name', 'strategus_results'),
                'cacheId': cacheId,
                "datasetID": datasetId,
                "tokenStudyCode": tokenStudyCode
            }
            drop_strategus_results(results_db_settings)

        if(upload_results):
            try:
                result_db_settings = {
                    'database_code': Variable.get('trex_strategus_results_db_name', 'strategus_results'),
                    'cache_id': cacheId,
                    "dataset_id": datasetId,
                    "token_study_code": tokenStudyCode
                }
                upload_strategus_results(study_analysis_result.data, f'/tmp/{flow_run_id}/results', result_db_settings)
            except Exception:
                logger.warning(f"Failed to upload strategus results to legacy DB (non-fatal): {tb.format_exc()}")

        # Check again right before zipping and uploading: the steps above can take long
        ensure_flow_run_not_cancelled(flow_run_id, logger, f'/tmp/{flow_run_id}')
        try:
            result_name = f"{studyName} [{databaseCode}]" if studyName else f"{tokenStudyCode} [{databaseCode}]"
            upload_results_to_api(
                f'/tmp/{flow_run_id}/results',
                result_name,
                {
                    "flowRunId": flow_run_id,
                    "tokenStudyCode": tokenStudyCode,
                    "databaseCode": databaseCode,
                    "datasetId": datasetId,
                },
                flow_run_id=flow_run_id,
            )
        except Exception:
            error_details = tb.format_exc()
            logger.error(f"Failed to upload results to API: {error_details}")
            create_markdown_artifact(
                key="strategus-results-upload-failure",
                markdown=(
                    f"## Strategus results upload failed\n\n"
                    f"Uploading results for `{result_name}` to the Strategus results API failed. "
                    f"This is now the only path results take, so the flow run is being marked as "
                    f"failed: no result was recorded and none will appear in the results UI.\n\n"
                    f"```\n{error_details}\n```"
                ),
            )
            results_upload_error = error_details

    except FlowRunCancelledError:
        # Run was cancelled: keep the saved study analysis as it is and let the abort through
        flow_run_cancelled = True
        raise
    except Exception as e:
        logger.error(f"Error executing Strategus analysis: {tb.format_exc()}")
    finally:
        if flow_run_cancelled:
            logger.info("Skipping update_study_analysis: flow run was cancelled")
        elif study_analysis_result is not None:
            strategus_api = StrategusAnalysisAPI()
            token_study_code = tokenStudyCode
            if(strategus_api.update_study_analysis(token_study_code, databaseCode, studyName, study_analysis_result.data)):
                logger.info(f"Successfully updated strategus analysis specification for study '{token_study_code}'")
        else:
            logger.warning("Skipping update_study_analysis: execute_strategus_task did not produce a result")

    if results_upload_error is not None:
        raise RuntimeError(f"Failed to upload results to API: {results_upload_error}")

@task(task_run_name="execute-strategus-taskrun")
def execute_strategus_task(generated_nodes, results, options):
    task_run_context = get_run_context().task_run.dict()
    strategus_node = get_strategus_node(options)
    return strategus_node.task(generated_nodes, results, task_run_context)

@flow(name="execute-nodes",
      flow_run_name="execute-nodes-flowrun",
      log_prints=True)
def execute_nodes_flow(graph, sorted_nodes, test):
    nodes = {}
    logger = Logger()

    try:
        for nodename in sorted_nodes:
            node = graph["nodes"][nodename]
            _input = get_incoming_edges(graph, nodes, nodename)
            if node["type"] not in [
                "time_at_risk_node",
                "cohort_generator_node",
                "cohort_diagnostic_node",
                "characterization_node", 
                "negative_control_outcome_cohort_node",
                "target_comparator_outcomes_node",
                "cohort_method_analysis_node",
                "default_covariate_settings_node",
                "study_population_settings_node",
                "cohort_incidence_target_cohorts_node",
                "cohort_incidence_node",
                "cohort_node",
                "outcomes_node",
                "cohort_method_node",
                "era_covariate_settings_node",
                "seasonality_covariate_settings_node",
                "calendar_time_covariate_settings_node",
                "study_population_settings_node",
                "nco_cohort_set_node",
                "self_controlled_case_series_analysis_node",
                "self_controlled_case_series_node",
                "patient_level_prediction_node",
                "exposure_node",
                "treatment_patterns_node",
                "kaplan_meier_node", 
                "cohort_survival_module_node"
            ]:
                logger.error(f"gen.py: execute_nodes: {node['type']} Node Type not known")
            else: 
                node_task_execution_wo = execute_node_task.with_options(
                    on_completion=[
                        partial(node_task_execution_hook, **dict(nodename=nodename, nodetype=node["type"], nodeobj=node["nodeobj"], input=_input, istest=test))],
                    on_failure=[
                        partial(node_task_execution_hook, **dict(nodename=nodename, nodetype=node["type"], nodeobj=node["nodeobj"], input=_input, istest=test))]
                )

                result = node_task_execution_wo(
                    nodename, node["type"], node["nodeobj"], _input, test)
                if(result.error): 
                    raise Exception(result.data)
                nodes[nodename] = result
    except Exception as e:
        logger.error(traceback.format_exc())
        raise Exception("Error executing nodes")
    return nodes

@task(task_run_name="execute-nodes-taskrun-{nodename}", log_prints=True)
def execute_node_task(nodename, node_type, node, input, test):
    logger = Logger()

    logger.debug(f"{nodename} task started, type: {node_type}")
    for k in input.keys():
        logger.debug(f"Input key: {k}, type: {type(input[k])}")

    # Get task run context
    task_run_context = TaskRunContext.get().task_run.model_dump()

    _node = node
    result = None
    if test:
        result = _node.test(task_run_context)
    else:
        match node_type:
            case ('cohort_diagnostic_node' | 'calendar_time_covariate_settings_node' |
                'cohort_generator_node' | 'time_at_risk_node' | 'default_covariate_settings_node' | 
                'study_population_settings_node' | 'cohort_incidence_target_cohorts_node' | 'cohort_node' | 
                'era_covariate_settings_node' | 'seasonality_covariate_settings_node' | 'nco_cohort_set_node'):
                result = _node.task(task_run_context)
            case _:
                result = _node.task(input, task_run_context)
    # logger.debug(f"Result: {result.serialize_result()}")
    return result


def runStrategus(json_graph, options):
    logger = Logger()
    try:
        root_flow_run_context = FlowRunContext.get().flow_run.dict()
    except Exception:
        root_flow_run_context = {"id":uuid4()}
    flow_run_id = str(root_flow_run_context.get("id"))
    
    token_study_code = options.get('tokenStudyCode', None)
    datasetId = options.get('datasetId', None)
    database_code = options.get('databaseCode', None)
    cache_id = options.get('cacheId', None)
    schema_name = options.get('schemaName', None)
    upload_results = options.get('uploadResults', False)
    update_results_schema = options.get('updateResultsSchema', upload_results)
    runTable1 = options.get('runTable1', False)

    if token_study_code:
        validate_token_study_code(token_study_code)
    if(not datasetId):
       raise Exception('DatasetId is missing')
    if(not database_code):
       raise Exception('Database code is missing')
    if(not schema_name):
       raise Exception('Schema name is missing')
    
    dbSettings = { "database_code": database_code, "cache_id": cache_id, "schema_name": schema_name, "dataset_id": datasetId, "token_study_code": token_study_code }
    base_path = f'/tmp/{flow_run_id}'
    work_folder = f'{base_path}/work'
    path_to_results = f'{base_path}/results'

    if(type(json_graph) == str):
        json_graph = json.loads(json_graph)

    analysisSpec = json_graph.get('analysisSpecification', {})
    
    if isinstance(analysisSpec, str):
        analysisSpec = json.loads(analysisSpec)

    analysisSpec = json.dumps(analysisSpec)
    defaultExecutionSettings = getRCdmExecutionSettings({
        "cacheId": cache_id,
        "dbName": cache_id if cache_id else database_code,
        "schemaName": schema_name,
        "workFolder": work_folder,
        "resultsFolder": path_to_results
    })
    executionSettings = json_graph.get('executionSettings', defaultExecutionSettings)

    execute_r_strategus(analysisSpec, executionSettings, dbSettings)
    # A cancelled run must not drop the results schema or create any result
    ensure_flow_run_not_cancelled(flow_run_id, logger, base_path)
    # updateResultsSchema and upload_results both require a tokenStudyCode to name the results schema
    if(update_results_schema and token_study_code):
        drop_strategus_results({
            'databaseCode': Variable.get('trex_strategus_results_db_name', 'strategus_results'),
            'cacheId': cache_id,
            'tokenStudyCode': token_study_code
        })

    if(upload_results and token_study_code):
        try:
            result_db_settings = {
                'database_code': Variable.get('trex_strategus_results_db_name', 'strategus_results'),
                'cache_id': cache_id,
                "dataset_id": datasetId,
                "token_study_code": token_study_code
            }
            upload_strategus_results(analysisSpec, path_to_results, result_db_settings)
        except Exception:
            logger.warning(f"Failed to upload strategus results to legacy DB (non-fatal): {tb.format_exc()}")

    # Check again right before zipping and uploading: the steps above can take long
    ensure_flow_run_not_cancelled(flow_run_id, logger, base_path)
    try:
        result_name = resolve_result_name(options, token_study_code, database_code)
        upload_results_to_api(
            path_to_results,
            result_name,
            {
                "flowRunId": flow_run_id,
                "tokenStudyCode": token_study_code or "",
                "databaseCode": database_code,
                "datasetId": datasetId,
            },
            flow_run_id=flow_run_id,
        )
    except Exception:
        error_details = tb.format_exc()
        logger.error(f"Failed to upload results to API: {error_details}")
        create_markdown_artifact(
            key="strategus-results-upload-failure",
            markdown=(
                f"## Strategus results upload failed\n\n"
                f"Uploading results for `{result_name}` to the Strategus results API failed. "
                f"This is now the only path results take, so the flow run is being marked as "
                f"failed: no result was recorded and none will appear in the results UI.\n\n"
                f"```\n{error_details}\n```"
            ),
        )
        raise


def drop_strategus_results(options):
    """
    Drops the Strategus results from the database.
    """
    token_study_code = options.get('tokenStudyCode', None)
    database_code = options.get('databaseCode', None)
    if(not token_study_code):
        raise Exception('TokenStudyCode is missing')

    if(not database_code):
       raise Exception('Database code is missing')

    drop_strategus_results_schema(dbSettings={
        'database_code': database_code,
        'cache_id': options.get('cacheId', None),
        'token_study_code': token_study_code
    })

# Following __main__ is meant for development purposes
# Enables to run the flow as a simple method, and not a prefect flow 
if __name__ == "__main__":
    # analysis-flow options
    options = {"tokenStudyCode":"treatment_patterns","datasetId":"88a35008-c89e-4779-9155-6d8f2db8f6e1","studyName":"treatment_patterns","test_mode":False,"schemaName":"demo_cdm","databaseCode":"demo_database","trace_config":{"trace_db":"alp","trace_mode":True},"uploadResults":True}

    json_graph = {}

    strategus_plugin.fn(
        json_graph=json_graph,
        options=options
    )
