import {
  CreateCacheFlowRun,
  CreateDcFlowRun,
  CreateDqdFlowRun,
  CreateFlowRunByMetadata,
  CreateGetVersionInfoFlowRun,
  CreateSemanticSearchFlowRun,
  ExecuteFlowRunByDeployment,
  Flow,
  FlowRunFilters,
} from "../types";
import { api } from "./api";
import { request, requestNoCache } from "./request";

import env from "../env";

const JOBPLUGIN_URL = "jobplugins/";

export class Dataflow {
  public getFlows() {
    return request<Flow[]>({
      baseURL: JOBPLUGIN_URL,
      url: "prefect/flow/list",
      method: "GET",
    });
  }

  public getDeploymentByFlowId(id: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow/${id}/deployment`,
      method: "GET",
    });
  }

  public addFlowFromFileDeployment(file?: File) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow/file-deployment`,
      method: "POST",
      data: { file },
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 600000,
    });
  }

  public addFlowFromGitUrlDeployment(url: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow/git-deployment`,
      method: "POST",
      data: { url },
      timeout: 600000,
    });
  }

  public executeFlowRunByDeployment(data: ExecuteFlowRunByDeployment) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow-run/deployment`,
      method: "POST",
      data: data,
    });
  }

  public deleteFlow(id: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow/${id}`,
      method: "DELETE",
    });
  }

  public getFlowRuns(filter: string, extraFilters: FlowRunFilters = {}) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "job-history/flow-runs",
      method: "GET",
      params: {
        filter,
        ...extraFilters,
      },
    });
  }

  public cancelFlowRun(flowRunId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow-run/${flowRunId}/cancellation`,
      method: "POST",
      data: {},
    });
  }

  public getFlowMetadata() {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "prefect/flow/metadata/list",
      method: "GET",
    });
  }

  public getDataQualityDataflowResults(flowRunId: string, datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/flow-run/${flowRunId}/results`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getDataQualityDataflowOverview(flowRunId: string, datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/flow-run/${flowRunId}/overview`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  // Stores a DataQualityDashboard results JSON as the dataset's latest data quality result.
  public uploadDataQuality(datasetId: string, file: File, uploadId: string, signal?: AbortSignal) {
    const data = new FormData();
    data.append("file", file);
    return requestNoCache<{ flowRunId: string }>({
      baseURL: JOBPLUGIN_URL,
      url: "dqd/data-quality/upload",
      method: "POST",
      params: { datasetId, uploadId },
      data,
      signal,
    });
  }

  // Starts loading Achilles results: one zip, or the CSV of each of the three tables.
  public uploadDataCharacterization(datasetId: string, files: File[], uploadId: string, signal?: AbortSignal) {
    const data = new FormData();
    files.forEach((file) => data.append("files", file));
    return requestNoCache<{ flowRunId: string }>({
      baseURL: JOBPLUGIN_URL,
      url: "dqd/data-characterization/upload",
      method: "POST",
      params: { datasetId, uploadId },
      data,
      signal,
    });
  }

  public cancelDataCharacterizationUpload(datasetId: string, uploadId: string) {
    return requestNoCache({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-characterization/upload/${uploadId}/cancellation`,
      method: "POST",
      params: { datasetId },
    });
  }

  public cancelDataQualityUpload(datasetId: string, uploadId: string) {
    return requestNoCache({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/upload/${uploadId}/cancellation`,
      method: "POST",
      params: { datasetId },
    });
  }

  public getDatasetLatestFlowRun(jobType: string, datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/${jobType}/flow-run/latest`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getDatasetReleaseFlowRun(jobType: string, datasetId: string, releaseId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/${jobType}/release/${releaseId}/flow-run`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public useDataQualityDatasetLatestCohortFlowRun(datasetId: string, cohortDefinitionId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/cohort/${cohortDefinitionId}/flow-run/latest`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public async getDataCharacterizationResults(flowRunId: string, sourceKey: string, datasetId: string): Promise<any> {
    if (env.REACT_APP_USE_PUBLIC_WEBAPI_PROXY === "true") {
      return api.publicWebapiProxyAPI.getDataCharacterizationResults(env.REACT_APP_PUBLIC_WEBAPI_DATASOURCE, sourceKey);
    } else {
      return request({
        baseURL: JOBPLUGIN_URL,
        url: `dqd/data-characterization/flow-run/${flowRunId}/results/${sourceKey}`,
        method: "GET",
        params: { datasetId: datasetId },
      });
    }
  }

  public async getDataCharacterizationResultsDrilldown(
    flowRunId: string,
    sourceKey: string,
    conceptId: string,
    datasetId: string
  ): Promise<any> {
    if (env.REACT_APP_USE_PUBLIC_WEBAPI_PROXY === "true") {
      return api.publicWebapiProxyAPI.getDataCharacterizationResultsDrilldown(
        env.REACT_APP_PUBLIC_WEBAPI_DATASOURCE,
        sourceKey,
        conceptId
      );
    } else {
      return request({
        baseURL: JOBPLUGIN_URL,
        url: `dqd/data-characterization/flow-run/${flowRunId}/results/${sourceKey}/${conceptId}`,
        method: "GET",
        params: { datasetId: datasetId },
      });
    }
  }

  public getHistoricalDataQuality(datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/history`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getHistoricalDataQualityByCategory(datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/category/history`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getHistoricalDataQualityByDomain(datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/domain/history`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getDomainContinuity(datasetId: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `dqd/data-quality/domain/continuity`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public createFlowRunByMetadata(data: CreateFlowRunByMetadata) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "prefect/flow-run/metadata",
      method: "POST",
      data: data,
    });
  }

  public createDqdFlowRun(data: CreateDqdFlowRun) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "dqd/data-quality/flow-run",
      method: "POST",
      data: data,
    });
  }

  public createDcFlowRun(data: CreateDcFlowRun) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "dqd/data-characterization/flow-run",
      method: "POST",
      data: data,
    });
  }

  public createGetVersionInfoFlowRun(data: CreateGetVersionInfoFlowRun) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "datamodel/get_version_info",
      method: "POST",
      data: data,
    });
  }

  public getDatamodels() {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "datamodel/list",
      method: "GET",
    });
  }

  public createCacheFlowRun(data: CreateCacheFlowRun) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "cachedb/create-file",
      method: "POST",
      data,
    });
  }

  public createSearchEmbeddingFlowRun(data: CreateSemanticSearchFlowRun) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "search-embedding/create",
      method: "POST",
      data,
    });
  }

  public createStudyAnalysisRun(data: { json_graph: any; options: any }) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "prefect/jupyter-kernel/flow-run/strategus",
      method: "POST",
      data,
    });
  }

  public createCleanUpStudySchemaRun(tokenStudyCode: string) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow-run/strategus/remove-results-schema/${tokenStudyCode}`,
      method: "DELETE",
    });
  }

  public getFlowRunState(flowId: string) {
    return requestNoCache({
      baseURL: JOBPLUGIN_URL,
      url: `prefect/flow-run/${flowId}/state`,
      method: "GET",
    });
  }

  public getPluginUploadStatus() {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "prefect/flow/default-deployment",
      method: "GET",
    });
  }

  public triggerPluginUpload() {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "prefect/flow/default-deployment",
      method: "POST",
    });
  }

  public triggerShinyLiveAssetDeployment(data: {
    datasetId: string;
    language: string;
    appCode: string;
    name: string;
    type: string;
  }) {
    return request({
      baseURL: JOBPLUGIN_URL,
      url: "shiny-live/flow-run",
      method: "POST",
      data,
    });
  }
}
