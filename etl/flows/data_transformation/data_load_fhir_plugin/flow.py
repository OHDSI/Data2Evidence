from __future__ import annotations
import pandas as pd
from typing import TYPE_CHECKING
import json
from prefect import flow, task
from prefect.logging import get_run_logger
from prefect.variables import Variable
from .types import DataloadOptions, FileType
from _shared_flow_utils.dao.DBDao import DBDao
from _shared_flow_utils.api.FhirAPI import FhirAPI
from _shared_flow_utils.api.PortalServerAPI import PortalServerAPI
from _shared_flow_utils.types import SupportedDatabaseDialects

if TYPE_CHECKING:
    from _shared_flow_utils.dao.daobase import DaoBase


@flow(log_prints=True)
def data_load_fhir_plugin(options: DataloadOptions):
    logger = get_run_logger()
    files = options.files
    truncate_tables = options.truncate_tables
    dataset_token = options.dataset_token
    try:
        fhir_database_code = Variable.get("fhir_database_code")
        dbdao = DBDao(dialect=SupportedDatabaseDialects.TREX, database_code=fhir_database_code)

        # Parse and validate every input file before touching the database
        files_with_tables: list[tuple[FileType, list[str]]] = []
        for incoming_file in files:
            logger.info(f"Validating file '{incoming_file.path}'")
            files_with_tables.append((incoming_file, get_unique_resource_types_from_file(incoming_file)))

        if truncate_tables:
            portal_server_api = PortalServerAPI()
            fhir_dataset_schema = get_fhir_dataset_schema(dataset_token, portal_server_api, logger)

        truncated_tables: set[str] = set()
        for incoming_file, file_tables in files_with_tables:
            if truncate_tables:
                tables_to_truncate = [table for table in file_tables if table not in truncated_tables]
                if tables_to_truncate:
                    truncate_fhir_tables(tables_to_truncate, fhir_dataset_schema, dbdao, logger)
                    truncated_tables.update(tables_to_truncate)
            load_data(dataset_token, incoming_file, logger)
    except Exception as e:
        logger.error(f"Error connecting to trex fhir database: {e}")
        raise e


def get_fhir_dataset_schema(dataset_token: str, portal_server_api: PortalServerAPI, logger) -> str:
    dataset = portal_server_api.get_dataset_by_token(dataset_token)

    if not isinstance(dataset, dict):
        raise ValueError(
            f"Invalid dataset response type for token '{dataset_token}': {type(dataset).__name__}"
        )

    schema_name = dataset.get("schemaName")
    fhir_dataset_id = dataset.get("fhirDatasetId")
    schema_identifier = schema_name if isinstance(schema_name, str) and schema_name.strip() else fhir_dataset_id

    if not isinstance(schema_identifier, str) or not schema_identifier.strip():
        raise ValueError(
            f"Invalid dataset response for token '{dataset_token}': expected non-empty 'schemaName' or 'fhirDatasetId'"
        )

    logger.info(
        f"Resolved FHIR dataset schema '{schema_identifier}' for dataset token '{dataset_token}'"
    )
    return schema_identifier
        
@task(log_prints=True)
def truncate_fhir_tables(table_list: list[str], schema: str, dbdao: DaoBase, logger):   
    # Truncate tables
    for table in table_list:
        logger.info(f"Truncating table '{schema}.{table}'")
        dbdao.truncate_table(schema, table)

def post_fhir_resource(resource, idx, json_file, fhir_api: FhirAPI, logger, study_token):
    """
    Common function to post a FHIR resource and handle errors.
    Raises ValueError if resourceType is missing.
    """
    resource_type = resource.get("resourceType") or resource.get("resource", {}).get("resourceType")
    if not resource_type:
        logger.error(f"No resourceType found for entry at index {idx} in file '{json_file}'. Aborting.")
        raise ValueError(f"No resourceType found for entry at index {idx} in file '{json_file}'")
    try:
        response = fhir_api.post(study_token, "" if resource_type == "Bundle" else resource_type, resource)
        logger.info(f"Posted resource {resource_type} for index {idx}: {response}")
    except Exception as e:
        logger.error(f"Error posting resource for index {idx}: {e}")
        raise e

@task(log_prints=True)
def load_data(dataset_token, json_file, logger):
    logger.debug(f"Loading data from file '{json_file}' into FHIR service")
    fhir_api = FhirAPI()
    try:
        if json_file.path.endswith('.ndjson'):
            with open(json_file.path, "r") as f:
                for idx, line in enumerate(f):
                    line = line.strip()
                    if not line:
                        continue
                    resource_data = json.loads(line)
                    logger.debug(f"Processing line {idx} in file '{json_file}'")
                    post_fhir_resource(resource_data, idx, json_file, fhir_api, logger, dataset_token)
        elif json_file.path.endswith('.json'):
            with open(json_file.path, "r") as f:
                logger.debug(f"Processing JSON file '{json_file}'")
                data = json.load(f)
                if isinstance(data, dict) and data.get("resourceType") == "Bundle":
                    logger.debug(f"Processing Bundle in file '{json_file}'")
                    response = fhir_api.post(studyToken=dataset_token, resourceType="", resource=data)
                    logger.info(f"Posted Bundle: {response}")
                elif isinstance(data, list):
                    for idx, entry in enumerate(data):
                        logger.debug(f"Processing entry {idx} in list from file '{json_file}'")
                        post_fhir_resource(entry, idx, json_file, fhir_api, logger, dataset_token)
                else:
                    logger.debug(f"Processing single resource in file '{json_file}'")
                    post_fhir_resource(data, 0, json_file, fhir_api, logger, dataset_token)
        else:
            logger.error(f"Unsupported file type for '{json_file}'. Only .ndjson and .json are supported.")
            return
    except Exception as e:
        logger.error(f"Error loading data from file '{json_file}': {e}")
        raise e

def _read_top_level_items(json_file: FileType) -> list:
    """
    Parses a .json or .ndjson file into its top-level items.
    - .ndjson: one item per non-empty line
    - .json: a list yields its elements; a single object (resource or Bundle) yields one item
    Raises ValueError for unsupported extensions, invalid JSON, or non-object items.
    """
    path = json_file.path
    if path.endswith('.ndjson'):
        items = []
        with open(path, "r") as f:
            for line_no, line in enumerate(f, start=1):
                line = line.strip()
                if not line:
                    continue
                try:
                    items.append(json.loads(line))
                except json.JSONDecodeError as e:
                    raise ValueError(f"Invalid JSON on line {line_no} of '{path}': {e}") from e
    elif path.endswith('.json'):
        with open(path, "r") as f:
            try:
                data = json.load(f)
            except json.JSONDecodeError as e:
                raise ValueError(f"Invalid JSON in '{path}': {e}") from e
        items = data if isinstance(data, list) else [data]
    else:
        raise ValueError(f"Unsupported file type for '{path}'. Only .ndjson and .json are supported.")

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            raise ValueError(
                f"Expected a FHIR resource object at index {idx} in '{path}', got {type(item).__name__}"
            )
    return items


def get_unique_resource_types_from_file(json_file: FileType) -> list[str]:
    """
    Returns the unique FHIR resourceType names found in a .json or .ndjson file.
    Supports a single resource, a Bundle, a JSON array of resources/Bundles, and NDJSON.
    For Bundles, the resource types of their entries are returned.
    Raises ValueError if the file cannot be parsed or an item has no resourceType.
    """
    resource_types: list[str] = []

    def add(rtype: str):
        # A non-text value would only fail at truncate time, after other tables are emptied
        if not isinstance(rtype, str):
            raise ValueError(f"resourceType must be a string, got {rtype!r} in file '{json_file.path}'")
        if rtype not in resource_types:
            resource_types.append(rtype)

    for idx, item in enumerate(_read_top_level_items(json_file)):
        rtype = item.get("resourceType") or (item.get("resource") or {}).get("resourceType")
        if rtype == "Bundle":
            for entry in item.get("entry") or []:
                entry_rtype = (entry.get("resource") or {}).get("resourceType")
                if entry_rtype:
                    add(entry_rtype)
        elif rtype:
            add(rtype)
        else:
            raise ValueError(f"No resourceType found for entry at index {idx} in file '{json_file.path}'")
    return resource_types