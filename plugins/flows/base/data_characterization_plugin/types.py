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

    @property
    def use_trex_connection(self) -> bool:
        """
        Whether to use the TREX sql connection or direct database connection.
        """
        return not self.useSourceConnection


class AchillesTableLocation(BaseModel):
    file: str
    # The CSV inside the file, when that is a zip.
    entry: Optional[str] = None


class DCUploadType(BaseModel):
    # Storage folder of the uploaded files; jobplugins has scanned and checked them.
    nodeId: str
    files: list[str]
    tables: dict[str, AchillesTableLocation]


class DCUploadOptionsType(BaseModel):
    """Load uploaded Achilles results instead of running Achilles."""

    # None only rebuilds what depends on the vocabulary, after that has moved.
    upload: Optional[DCUploadType]
    datasetId: str
    resultsSchema: str
    # With trex, "<catalog>.<schema>": it can be another dataset's cache.
    vocabSchemaName: str
    # Used in this order when that one can't be read.
    fallbackVocabSchemas: list[str] = []
    # Empty for a dataset without a CDM, which only has a cache.
    databaseCode: str = ""
    isNoCdm: bool = False
    cacheId: Optional[str] = None
    useSourceConnection: bool = False
    webapiSourceKey: str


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
