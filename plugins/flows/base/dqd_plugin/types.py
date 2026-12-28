from typing import Optional, List
from pydantic import BaseModel, computed_field


class DqdOptionsType(BaseModel):
    datasetId: str
    schemaName: str
    databaseCode: str
    cacheId: Optional[str] = None
    cdmVersionNumber: str
    vocabSchemaName: str
    resultsSchemaName: str
    releaseDate: str
    cohortDefinitionId: Optional[str] = None
    checkNames: Optional[List[str]] = None
    cohortDatabaseSchema: Optional[str] = None
    cohortTableName: Optional[str] = "cohort"
    # Run against the source database instead of the trex cache. The trex pgwire
    # passthrough cannot resolve HANA schemas, so a HANA dataset routed through
    # it fails before reaching the database and DQD had no way to opt out.
    # Mirrors DCOptionsType.useSourceConnection.
    useSourceConnection: Optional[bool] = False

    @property
    def use_trex_connection(self) -> bool:
        """
        Whether to use the TREX sql connection or direct database connection.
        """
        return not self.useSourceConnection


class DqdParams(DqdOptionsType):
    # DQD-specific parameters with defaults
    outputFolder: str = "dqd_output"
    setDBDriverEnv: str
    connectionDetails: str
    materializedCohortDatabaseSchema: Optional[str] = None

    numThreads: int = 1
    checkLevels: list = ['TABLE','FIELD','CONCEPT']
    writeToTable: bool = False
    sqlOnly: bool = False
    verboseMode: bool = True

    @computed_field
    def outputFile(self) -> str:
        return f"{self.schemaName}.json" if self.schemaName else "output.json"

    def resolve_cohort_schema(self, cdm_database_schema: str, *, is_hana: bool) -> str:
        override = self.materializedCohortDatabaseSchema or self.cohortDatabaseSchema
        if override:
            return override
        # Full CDM checks read COHORT and COHORT_DEFINITION alongside PERSON.
        # The separate results schema can be empty for an existing CDM.
        if self.use_trex_connection and not is_hana and not self.cohortDefinitionId:
            return cdm_database_schema
        return self.resultsSchemaName

    def to_json_dict(self, *, cohort_schema: str) -> dict:
        """
        Serialize only the required fields for DQD R script input.
        """
        return {
            "schemaName": self.schemaName,
            "databaseCode": self.databaseCode,
            "cdmVersionNumber": self.cdmVersionNumber,
            "vocabSchema": self.vocabSchemaName,
            "resultsSchema": self.resultsSchemaName,
            "releaseDate": self.releaseDate,
            "cohortDefinitionId": self.cohortDefinitionId,
            "outputFolder": self.outputFolder,
            "checkNames": self.checkNames,
            "cohortDatabaseSchema": cohort_schema,
            "cohortTableName": self.cohortTableName,
        }
