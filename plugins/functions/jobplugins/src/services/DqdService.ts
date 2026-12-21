import { AnalyticsSvcAPI } from "../api/AnalyticsAPI.ts";
import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { datasetIdTag, PrefectAPI } from "../api/PrefectAPI.ts";
import {
  DATA_QUALITY_DOMAINS,
  FLOW_RUN_STATE_TYPES,
  PrefectDeploymentName,
  PrefectFlowName,
  PrefectTagNames,
} from "../const.ts";
import {
  IDataCharacterizationResult,
  IDataQualityResult,
  IDomainContinuityResult,
} from "../types.ts";
import { DataQualityOverviewParser } from "../utils/DataQualityOverviewParser.ts";
import { parseCdmVersionForOhdsi } from "../utils/OhdsiParser.ts";
import { assertDatasetPrerequisites } from "../utils/datasetPrerequisites.ts";
import {
  DC_DIRECT_DIALECTS_USE_TREX_VARIABLE,
  isTruthyVariable,
} from "./dcTarget.ts";

export class DqdService {
  private dataQualityOverviewParser = new DataQualityOverviewParser();

  private flowRunNamePrefix: string = "DQD";

  public async getDataQualityResult(flowRunId: string, token: string) {
    const prefectApi = new PrefectAPI(token);

    const completedFlowRun = await prefectApi.pollFlowRunCompletion(flowRunId);

    const artifacts = await prefectApi.getFlowRunsArtifactsByFlowRunId(
      completedFlowRun.flowRunId
    );

    if (artifacts.length === 0) {
      return null;
    }

    const artifactData = JSON.parse(artifacts[0].data);
    return artifactData.CheckResults;
  }

  public async getDataQualityOverview(flowRunId: string, token: string) {
    const prefectApi = new PrefectAPI(token);

    const completedFlowRun = await prefectApi.pollFlowRunCompletion(flowRunId);

    const artifacts = await prefectApi.getFlowRunsArtifactsByFlowRunId(
      completedFlowRun.flowRunId
    );
    if (artifacts.length === 0) {
      return null;
    }

    const artifactData = JSON.parse(artifacts[0].data) as IDataQualityResult;
    const checkResults = artifactData.CheckResults;
    const derivedResults = this.dataQualityOverviewParser.parse(checkResults);
    const dqdVersion = artifactData.Metadata?.[0]?.dqdVersion;
    const timing = this.buildTiming(completedFlowRun, artifactData);

    return {
      ...derivedResults,
      ...(Object.keys(timing).length > 0 ? { timing } : {}),
      ...(dqdVersion ? { dqdVersion } : {}),
    };
  }

  /**
   * Prefect's flow-run clock is the source of truth: the artifact only has a
   * rounded duration string and zone-less timestamps in the worker's timezone.
   * Each key falls back to the artifact when Prefect has no value for it.
   */
  private buildTiming(
    flowRun: {
      startTime?: string | null;
      endTime?: string | null;
      totalRunTime?: number | null;
    },
    artifact: IDataQualityResult
  ) {
    const startTime = flowRun.startTime ?? undefined;
    const endTime = flowRun.endTime ?? undefined;
    let seconds: number | undefined = flowRun.totalRunTime || undefined;
    if (seconds === undefined && startTime && endTime) {
      const diff = (Date.parse(endTime) - Date.parse(startTime)) / 1000;
      seconds = diff > 0 ? diff : undefined;
    }
    seconds ??= Array.isArray(artifact.executionTimeSeconds)
      ? artifact.executionTimeSeconds[0]
      : artifact.executionTimeSeconds;
    return {
      ...this.getArtifactTimingValue(
        "startTimestamp",
        startTime ?? artifact.startTimestamp
      ),
      ...this.getArtifactTimingValue(
        "endTimestamp",
        endTime ?? artifact.endTimestamp
      ),
      ...(seconds !== undefined
        ? { executionTimeSeconds: seconds }
        : this.getArtifactTimingValue("executionTime", artifact.executionTime)),
    };
  }

  private getArtifactTimingValue<T>(key: string, value?: T | T[]) {
    const scalarValue = Array.isArray(value) ? value[0] : value;
    return scalarValue === undefined ? {} : { [key]: scalarValue };
  }

  public async getLatestFlowRunWithoutCohort(datasetId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const flowRuns = await this.getDatasetFlowRuns(
      datasetId,
      PrefectTagNames.DQD,
      portalServerApi,
      prefectApi
    );

    return flowRuns.find(
      (flowRun) => !flowRun.parameters.options.cohortDefinitionId
    );
  }

  public async getLatestFlowRunWithCohort(
    datasetId: string,
    cohortDefinitionId: string,
    token: string
  ) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const flowRuns = await this.getDatasetFlowRuns(
      datasetId,
      PrefectTagNames.DQD,
      portalServerApi,
      prefectApi
    );

    const cohortflowRuns = flowRuns.filter((flowRun) => {
      return (
        flowRun.parameters.options.cohortDefinitionId === cohortDefinitionId
      );
    });

    if (cohortflowRuns.length === 0) {
      return null;
    }

    return cohortflowRuns[0];
  }

  public async getFlowRunByReleaseId(
    datasetId: string,
    releaseId: string,
    token: string
  ) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const flowRuns = await this.getDatasetFlowRuns(
      datasetId,
      PrefectTagNames.DQD,
      portalServerApi,
      prefectApi
    );

    return flowRuns.find(
      (run) => run.parameters.options.releaseId === releaseId.toString()
    );
  }

  public async createDataQualityFlowRun(
    dataQualityFlowRunDto: any,
    token: string
  ) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const analyticsSvcApi = new AnalyticsSvcAPI(token);

    const {
      datasetId,
      comment,
      vocabSchemaName,
      releaseId,
      cohortDefinitionId,
      useSourceConnection,
    } = dataQualityFlowRunDto;

    const dataset = await portalServerApi.getDataset(datasetId);
    const {
      databaseCode,
      schemaName,
      vocabSchemaName: vocabSchema,
      resultsSchemaName: resultsSchema,
    } = dataset;
    const cacheId = dataset.cacheId ?? databaseCode;
    // Same rule as data characterization: HANA cannot be reached through the
    // trex pgwire passthrough, so it runs on the source unless the caller says
    // otherwise or the Prefect switch sends it back through trex.
    const directDialectsUseTrex = isTruthyVariable(
      await prefectApi.getVariableValue(DC_DIRECT_DIALECTS_USE_TREX_VARIABLE),
    );
    const resolvedUseSourceConnection = useSourceConnection ??
      (dataset.dialect?.toLowerCase() === "hana" && !directDialectsUseTrex);
    const releaseDate = (
      await this.getReleaseDate(releaseId, portalServerApi)
    ).split("T")[0];

    // Before the version lookup, so a partial CDM is reported as the tables it
    // lacks rather than as whichever read failed first.
    await assertDatasetPrerequisites(analyticsSvcApi, "Data Quality", datasetId);

    const cdmVersionNumber = await analyticsSvcApi.getCdmVersion(datasetId);
    // Handle case where CDM version is not found for the dataset, as CDM version is required to run DQD flow
    if (!cdmVersionNumber) {
      throw new Error(`CDM version not found for dataset ${datasetId}`);
    }

    const name = `${this.flowRunNamePrefix}_${databaseCode}.${schemaName}`;
    const parameters = {
      options: {
        schemaName,
        databaseCode,
        cacheId,
        datasetId,
        cdmVersionNumber: parseCdmVersionForOhdsi(cdmVersionNumber),
        vocabSchemaName: vocabSchema || vocabSchemaName,
        resultsSchemaName: resultsSchema || schemaName,
        comment,
        cohortDefinitionId,
        releaseId,
        releaseDate,
        useSourceConnection: resolvedUseSourceConnection,
      },
    };

    const flowRunId = await prefectApi.createFlowRun(
      name,
      PrefectDeploymentName.DQD,
      PrefectFlowName.DQD,
      parameters,
      null,
      [datasetIdTag(datasetId)]
    );

    await prefectApi.createInputAuthToken(flowRunId);

    Promise.any([
      new Promise(() => {
        setTimeout(async () => {
          const msg = "Prefect input authtoken deletion";
          try {
            (await prefectApi.deleteInputAuthToken(flowRunId))
              ? console.log(`${msg} successful`)
              : console.log(`${msg} failed`);
          } catch (error) {
            console.log(`${msg} failed`);
            console.error(error);
          }
        }, 1000 * 60 * 5);
      }),
    ]);

    return { flowRunId };
  }

  public async getDataQualityHistoryByCategory(
    datasetId: string,
    token: string
  ) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const dataQualityResults = await this.getDatasetDataQualityResults(
      datasetId,
      portalServerApi,
      prefectApi
    );

    return dataQualityResults
      .map((dataQualityResult) => {
        return {
          cdmReleaseDate: dataQualityResult.Metadata[0].cdmReleaseDate,
          failed: {
            completeness: dataQualityResult.Overview.countFailedCompleteness[0],
            conformness: dataQualityResult.Overview.countFailedConformance[0],
            plausibility: dataQualityResult.Overview.countFailedPlausibility[0],
          },
        };
      })
      .sort(
        (a, b) =>
          this.getDateTime(a.cdmReleaseDate) -
          this.getDateTime(b.cdmReleaseDate)
      );
  }

  public async getDataQualityHistory(datasetId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const dataQualityResults = await this.getDatasetDataQualityResults(
      datasetId,
      portalServerApi,
      prefectApi
    );

    return dataQualityResults
      .map((dataQualityResult) => {
        return {
          cdmReleaseDate: dataQualityResult.Metadata[0].cdmReleaseDate,
          failed: dataQualityResult.Overview.countOverallFailed[0],
        };
      })
      .sort(
        (a, b) =>
          this.getDateTime(a.cdmReleaseDate) -
          this.getDateTime(b.cdmReleaseDate)
      );
  }
  public async getDataQualityHistoryByDomain(datasetId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    const dataQualityResults = await this.getDatasetDataQualityResults(
      datasetId,
      portalServerApi,
      prefectApi
    );

    return dataQualityResults
      .map((dataQualityResult) => {
        const domainFailures = dataQualityResult.CheckResults.reduce(
          (acc, cr) => {
            if (DATA_QUALITY_DOMAINS.includes(cr.cdmTableName)) {
              acc[cr.cdmTableName] = (acc[cr.cdmTableName] ?? 0) + cr.failed;
            } else {
              console.warn(
                `Data quality check results missing CDM table name: ${JSON.stringify(
                  cr
                )}`
              );
            }
            return acc;
          },
          {}
        );

        return {
          cdmReleaseDate: dataQualityResult.Metadata[0].cdmReleaseDate,
          failed: { ...domainFailures },
        };
      })
      .sort(
        (a, b) =>
          this.getDateTime(a.cdmReleaseDate) -
          this.getDateTime(b.cdmReleaseDate)
      );
  }

  public async getDatasetDomainContinuity(datasetId: string, token: string) {
    const prefectApi = new PrefectAPI(token);
    const portalServerApi = new PortalServerAPI(token);
    // exportToAres artifacts come from data characterization runs, not DQD.
    const flowRuns = (
      await this.getDatasetFlowRuns(
        datasetId,
        PrefectTagNames.DATA_CHARACTERIZATION,
        portalServerApi,
        prefectApi,
        "DC"
      )
    ).filter(
      (flowRun) => flowRun.state_type === FLOW_RUN_STATE_TYPES.COMPLETED
    );

    const flowRunIds = flowRuns.map((run) => run.id);
    if (!flowRunIds.length) {
      return [];
    }
    const artifacts = await this.getDqdResults(prefectApi, flowRunIds);

    // Merge per domain; a later run may add a domain the earlier ones lack.
    const byDomain = new Map<string, IDomainContinuityResult>();
    artifacts
      .map((artifact) => this.parseArtifactData(artifact))
      .filter((result) => this.isDataCharacterizationResult(result))
      .forEach((result: IDataCharacterizationResult) => {
        for (const r of this.transformToDomainContinuity(result)) {
          const existing = byDomain.get(r.domain);
          if (existing) {
            existing.records.push(...r.records);
          } else {
            byDomain.set(r.domain, r);
          }
        }
      });
    for (const domain of byDomain.values()) {
      domain.records.sort((a, b) =>
        a.cdmReleaseDate.localeCompare(b.cdmReleaseDate)
      );
    }
    return [...byDomain.values()];
  }

  private async getDatasetDataQualityResults(
    datasetId: string,
    portalServerApi: PortalServerAPI,
    prefectApi: PrefectAPI
  ) {
    // Cohort runs check only a subset of patients; history covers the whole dataset.
    const flowRuns = (
      await this.getDatasetFlowRuns(
        datasetId,
        PrefectTagNames.DQD,
        portalServerApi,
        prefectApi
      )
    ).filter(
      (flowRun) =>
        flowRun.state_type === FLOW_RUN_STATE_TYPES.COMPLETED &&
        !flowRun.parameters?.options?.cohortDefinitionId
    );
    const flowRunIds = flowRuns.map((run) => run.id);
    if (!flowRunIds.length) {
      return [];
    }
    const artifacts = await this.getDqdResults(prefectApi, flowRunIds);

    return artifacts
      .map((artifact) => this.parseArtifactData(artifact))
      .filter((result) => this.isDataQualityResult(result))
      .map((result) => result as IDataQualityResult);
  }

  /** Prefect stores the artifact payload as a JSON string in `data`. */
  private parseArtifactData(artifact: { data?: string }) {
    try {
      return JSON.parse(artifact.data ?? "");
    } catch {
      return null;
    }
  }

  private async getDqdResults(prefectApi: PrefectAPI, flowRunIds: string[]) {
    let dqdResults;
    try {
      dqdResults = await prefectApi.getFlowRunsArtifacts(flowRunIds);
      return dqdResults;
    } catch (error) {
      throw error;
    }
  }

  // Type Gurad helper functions
  private isDataQualityResult = (
    result: Record<string, any>
  ): result is IDataQualityResult => {
    if (result) {
      const keys = ["Metadata", "Overview", "CheckResults"] as const;
      for (const key of keys) {
        if (
          !Object.prototype.hasOwnProperty.call(result, key) ||
          result[key] === undefined
        ) {
          return false;
        }
      }
      return true;
    }
    return false;
  };

  private async getDatasetFlowRuns(
    datasetId: string,
    tags: string[],
    portalServerApi: PortalServerAPI,
    prefectApi: PrefectAPI,
    flowRunNamePrefix = this.flowRunNamePrefix
  ) {
    const { databaseCode, schemaName } = await portalServerApi.getDataset(
      datasetId
    );
    return await prefectApi.getFlowRunsByDataset(
      datasetId,
      tags,
      `${flowRunNamePrefix}_${databaseCode}.${schemaName}`
    );
  }

  private async getReleaseDate(
    releaseId: string,
    portalServerApi: PortalServerAPI
  ): Promise<string> {
    if (releaseId) {
      const datasetRelease = await portalServerApi.getDatasetReleaseById(
        releaseId
      );
      return datasetRelease.releaseDate;
    }
    return new Date().toISOString();
  }

  private getDateTime(dateValue: string) {
    return dateValue ? new Date(dateValue).getTime() : 0;
  }

  private transformToDomainContinuity(result: IDataCharacterizationResult) {
    const aresResult = result.exportToAres;
    const domainsRecords = aresResult["records-by-domain"];
    const domainIndexes: { [key: string]: number } = {};
    return domainsRecords.reduce<IDomainContinuityResult[]>((acc, record) => {
      const domain = record.domain;
      const cdmReleaseDate = aresResult.cdmReleaseDate;
      const newCount = {
        cdmReleaseDate: `${cdmReleaseDate.substring(
          0,
          4
        )}-${cdmReleaseDate.substring(4, 6)}-${cdmReleaseDate.substring(6)}`,
        count: record.countRecords,
      };
      if (domainIndexes.hasOwnProperty(domain)) {
        const domainRecord = acc[domainIndexes[domain]];
        domainRecord.records.push(newCount);
      } else {
        domainIndexes[domain] = acc.length;
        acc.push({
          domain,
          records: [newCount],
        });
      }
      return acc;
    }, []);
  }

  private isDataCharacterizationResult = (
    result: Record<string, any>
  ): result is IDataCharacterizationResult => {
    if (result) {
      if (!Object.prototype.hasOwnProperty.call(result, "exportToAres")) {
        return false;
      }

      const aresResult = result["exportToAres"];
      const keys = ["cdmReleaseDate", "records-by-domain"] as const;

      for (const key of keys) {
        if (
          !Object.prototype.hasOwnProperty.call(aresResult, key) ||
          aresResult[key] === undefined
        ) {
          return false;
        }
      }
      return true;
    }
    return false;
  };
}
