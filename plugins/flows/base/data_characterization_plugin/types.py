from typing import Optional
from pydantic import BaseModel


class DCOptionsType(BaseModel):
    schemaName: str
    databaseCode: str
    cacheId: Optional[str] = None
    cdmVersionNumber: str
    vocabSchemaName: str
    releaseDate: Optional[str] = None
    resultsSchema: str
    executeConceptRecordCount: Optional[bool] = True
    datasetId: Optional[str] = None
    # webapi-typed datasets run DC directly on the source database (postgres/
    # bigquery) so Achilles results land in the WebAPI Results daimon schema.
    useSourceConnection: Optional[bool] = False
    # The WebAPI source registered for this dataset (its id), set by jobplugins for
    # webapi datasets. Its cached CDM results reports are cleared after the run.
    webapiSourceKey: Optional[str] = None
    # Set by jobplugins when the results schema is a fixed one that Atlas also
    # writes to (a webapi dataset's or a WebAPI data mart's). The run then clears
    # only the tables DC produces and never drops the schema.
    preserveResultsSchema: Optional[bool] = False

    @property
    def use_trex_connection(self) -> bool:
        """
        Whether to use the TREX sql connection or direct database connection.
        """
        return not self.useSourceConnection

    @property
    def owns_results_schema(self) -> bool:
        """
        Whether the results schema belongs to this run alone, so the run may clear
        every results table and drop the schema on failure. Role assignment
        follows `use_trex_connection` instead (and does nothing on trex).
        A run owns it only if it is on trex, the dataset is not a WebAPI source
        (`webapiSourceKey` set, Atlas shares the schema) and the schema is not a
        fixed one (`preserveResultsSchema`). Source-connection runs never own it.
        """
        return self.use_trex_connection and not (
            self.preserveResultsSchema or self.webapiSourceKey
        )

    @property
    def checks_cache_catalog(self) -> bool:
        """
        Whether the run must confirm it landed in the cache catalog before writing.
        A failed `USE <cacheId>` is tolerated by the connection, which then writes
        into trex's default catalog instead; for a fixed results schema that must
        fail the run. Only trex connections whose cacheId differs from the
        databaseCode issue a `USE` at all.
        """
        return bool(
            self.preserveResultsSchema
            and self.use_trex_connection
            and self.cacheId
            and self.cacheId != self.databaseCode
        )


class AchillesParams(DCOptionsType):
    # Achilles-specific parameters with defaults
    outputFolder: str = "achilles_output"
    setDBDriverEnv: str
    connectionDetails: str

    numThreads: int = 1
    excludeAnalysisIds: str = ""

    createTable: bool = True
    createIndices: bool = True
    sqlOnly: bool = False
    verboseMode: bool = False
    # True when the underlying dataset is HANA served via the trex pgwire passthrough.
    # Used to render HANA-dialect SQL in Achilles while keeping the postgres/pgwire driver.
    is_hana: bool = False
    # BigQuery has no temp tables: SqlRender emulates them in this schema
    # (options(sqlRenderTempEmulationSchema=...)). Set only for direct-BigQuery
    # runs; empty string disables emulation.
    tempEmulationSchema: str = ""
