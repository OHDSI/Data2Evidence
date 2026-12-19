from enum import Enum

from dataclasses import dataclass

from typing_extensions import Self
from typing import Optional, List, Dict, Set

from pydantic import BaseModel, Field, model_validator


@dataclass
class QueryColumns:
    """
    Dataclass to hold columns used for constructing queries
    """
    table: str
    columns_to_copy: Set[str]
    patient_filter_col: str | None
    timestamp_filter_col: str | None
    utc_timestamp_columns: tuple[str, ...] = ()
    # End of a period table's period; set only together with timestamp_filter_col.
    timestamp_end_col: str | None = None


@dataclass
class CopyParameters:
    """
    Dataclass to hold parameters for creating cache
    """

    source_database: str
    target_database: str
    source_schema: str
    target_schema: str
    vocab_schema: str | None

    patient_filter: List[int] | None
    table_filter: Dict[str, List[str]] | None
    timestamp_filter: str | None

    fts_tables: List[str]

    limit_statement: str

    chunk_size: int | None

    # Discard any resumable partial copy for this schema before planning.
    fresh_copy: bool = False
    # Plan and log only: nothing is created, copied or dropped.
    dry_run: bool = False
    # Results-schema pass only: WebAPI-written tables there survive a refresh.
    protect_webapi_results: bool = False
    # Create every table as an empty shell and copy no rows. Tables that already
    # exist are left as they are, rows included.
    structure_only: bool = False
    # Set for the CDM pass of a WebAPI data mart build (results_structure_only):
    # add the vocabulary tables even when the user's table filter leaves them out,
    # since WebAPI needs a vocabulary in the cache. Off for every other copy.
    include_vocab_tables: bool = False


class DatamartTableConfig(BaseModel):
    table_name: str = Field(alias="tableName")
    columns_to_be_copied: List[str] = Field(alias="columnsToBeCopied")

    class Config:
        # Accept field name and aliases as input
        validate_by_name = True


class DatamartConfig(BaseModel):
    timestamp: Optional[str] = Field(default=None)

    table_config: Optional[List[DatamartTableConfig]] = Field(
        default=None, alias="tableConfig"
    )

    patients_to_be_copied: Optional[List[int]] = Field(
        default=None, alias="patientsToBeCopied"
    )

    def table_config_to_dict(self) -> Dict[str, List[str]] | None:
        """
        Converts the table_config list to a dictionary mapping table names to columns.
        """
        if not self.table_config:
            return None
        return {
            cfg.table_name: cfg.columns_to_be_copied for cfg in self.table_config
        }

    class Config:
        # Accept field name and aliases as input
        validate_by_name = True


class CacheFlowAction(str, Enum):
    CREATE_DATAMART_CACHE = "create_datamart_cache"
    GET_VERSION_INFO = "get_version_info"


class CreateCacheOptions(BaseModel):
    flow_action_type: CacheFlowAction = Field(alias="flowActionType")

    database_code: Optional[str] = Field(default=None, alias="databaseCode")
    cache_id: Optional[str] = Field(default=None, alias="cacheId")
    schema_name: Optional[str] = Field(default=None, alias="schemaName")
    vocab_schema_name: Optional[str] = Field(default=None, alias="vocabSchemaName")
    results_schema_name: Optional[str] = Field(
        default=None, alias="resultsSchemaName")
    chunk_size: Optional[int] = Field(default=None, alias="chunkSize")

    # Discard the partial state left by a failed run instead of resuming it.
    # Only tables that are not already COMPLETE are discarded, and only once
    # per (flow run, target schema) -- see checkpoint.apply_fresh_copy.
    fresh_copy: Optional[bool] = Field(default=False, alias="freshCopy")

    # Plan and log only. Nothing is created, copied or dropped; dryRun wins
    # over freshCopy.
    dry_run: Optional[bool] = Field(default=False, alias="dryRun")

    # Optional flag used to determine which tables to create duckdb FTS indexes.
    # By default creates FTS indexes for concept and concept_synonym tables.
    # If required, more table names can be added accordingly to the keys in DUCKDB_FULLTEXT_SEARCH_CONFIG
    tables_to_create_duckdb_fts_index: Optional[List[str]] = Field(
        default=["concept", "concept_synonym"], alias="tablesToCreateDuckdbFtsIndex"
    )

    snapshot_schema_name: Optional[str] = Field(
        default=None, alias="snapshotSchemaName"
    )

    snapshot_copy_config: Optional[DatamartConfig] = Field(
        default=None, alias="snapshotCopyConfig"
    )

    datasets: Optional[List[Dict]] = Field(default=None)

    # Build the results schema as empty tables instead of copying the parent's
    # results. Set for a data mart of a WebAPI dataset: Atlas, Data
    # Characterization and Patient Analytics fill its results schema themselves.
    results_structure_only: bool = Field(default=False, alias="resultsStructureOnly")

    @property
    def runs_results_pass(self) -> bool:
        """Whether the results schema is built after the CDM schema.

        A snapshot config, even an empty one, skips the results copy, unless
        the results schema is built structure-only, which copies no rows.
        """
        if not self.results_schema_name or self.results_schema_name == self.schema_name:
            return False
        return self.results_structure_only or not self.snapshot_copy_config

    @property
    def target_schema_name(self) -> str:
        """
        Returns snapshot_schema_name if provided, otherwise returns schema_name.
        """
        return self.snapshot_schema_name or self.schema_name

    @property
    def use_trex_connection(self) -> bool:
        return True

    @model_validator(mode="after")
    def check_required_fields(self) -> Self:
        # Mapping of required fields for each flow action type
        required_fields_map = {
            CacheFlowAction.CREATE_DATAMART_CACHE: [
                "database_code",
                "schema_name",
                "tables_to_create_duckdb_fts_index",
            ],
            CacheFlowAction.GET_VERSION_INFO: ["datasets"],
        }

        required_fields = required_fields_map.get(self.flow_action_type, [])

        # Check for missing required fields
        missing = [field for field in required_fields if getattr(
            self, field) is None]

        if missing:
            raise ValueError(
                f"Missing required fields for {self.flow_action_type}: {', '.join(missing)}"
            )
        return self

    class Config:
        # Make model store raw values instead of enum object
        use_enum_values = True
        # Accept field name and aliases as input
        validate_by_name = True

    @model_validator(mode="after")
    def validate_trex_connection_and_flow_action(self) -> Self:
        if (
            self.flow_action_type == CacheFlowAction.GET_VERSION_INFO
            and not self.use_trex_connection
        ):
            raise ValueError(
                f"If flow_action_type is '{CacheFlowAction.GET_VERSION_INFO}', use_trex_connection must be True."
            )
        return self


class CreateCDWValidationConfig(BaseModel):
    databaseCode: str
    cacheId: Optional[str] = None
    schemaName: str
    trex_connection: Optional[bool] = True

    @property
    def use_trex_connection(self) -> bool:
        return True