import { request, requestNoCache } from "./request";
import {
  NewStudyDetailInput,
  Study,
  Tenant,
  IFeature,
  SystemFeature,
  UpdateStudyMetadataInput,
  UpdateStudyDetailInput,
  DatasetFilter,
  DatasetQueryRole,
  CreateHanaReleaseInput,
  PaConfig,
  DatasetTagConfig,
  DatasetAttributeConfig,
  FeatureInput,
  Config,
  ViewerCode,
  ViewerCodeQuery,
  ViewerCodeWithQueries,
  ResourceUploadConfig,
} from "../types";
import { AiConfig, AiConfigInput, AiConfigUpdateInput } from "../types/aiConfig";
import { ConfigTypes, LogResponseType } from "../constant";
const SYSTEM_PORTAL_URL = "system-portal/";

export class SystemPortal {
  public logAuditResponse(response: LogResponseType) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "audit/log",
      method: "POST",
      data: { response },
    });
  }

  public getTenants() {
    return request<Tenant[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "tenant/list",
      method: "GET",
    });
  }

  public getFeatures() {
    return request<IFeature[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "feature/list",
      method: "GET",
    });
  }

  public setFeatures(features: FeatureInput[]) {
    return request<IFeature[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "feature",
      method: "POST",
      data: { features },
    });
  }

  public getDataset(id: string) {
    return request<Study>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset`,
      method: "GET",
      params: { datasetId: id },
    });
  }

  public getDatasets(role: DatasetQueryRole, searchText: string | undefined, params: URLSearchParams) {
    params.set("role", role);
    if (searchText) params.set("searchText", searchText);

    return request<Study[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/list" + (role == "systemAdmin" ? "/systemadmin" : ""),
      method: "GET",
      params,
    });
  }

  public createDatasetDetail(dataset: NewStudyDetailInput) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/detail",
      method: "POST",
      data: dataset,
    });
  }

  public updateDatasetDetail(dataset: UpdateStudyDetailInput) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/detail",
      method: "PUT",
      data: dataset,
    });
  }

  public deleteDataset(id: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset`,
      method: "DELETE",
      params: { datasetId: id },
    });
  }

  public transformToWebApi(datasetId: string) {
    return request<{ id: string; transformed: boolean; reason?: string }>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/${datasetId}/transform-to-webapi`,
      method: "POST",
    });
  }

  public refreshWebApiCache(datasetId: string) {
    return request<{ success: boolean; databaseCode: string; error?: string }>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/${datasetId}/refresh-cache`,
      method: "POST",
    });
  }

  public getCacheStatus(datasetId: string) {
    return request<{
      ready: boolean;
      cacheExists: boolean;
      cacheAttached: boolean;
      lastModified: number | null;
      activeJobStatus?: string | null;
      lastJobError?: string | null;
    }>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/${datasetId}/cache-status`,
      method: "GET",
    });
  }

  public getDatasetFilterScopes() {
    return request<DatasetFilter>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/filter-scopes",
      method: "GET",
    });
  }

  public getSystemFeatures() {
    return request<SystemFeature[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "system/feature/list",
      method: "GET",
    });
  }

  public updateDataset(metadata: UpdateStudyMetadataInput) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset",
      method: "PUT",
      data: metadata,
    });
  }

  public getResources(datasetId: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/resource/list`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getResourceUploadConfig() {
    return request<ResourceUploadConfig>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/resource/config`,
      method: "GET",
    });
  }

  // Runs every upload rule, and the malware scan if the deployment has it on,
  // without storing the file. "not-scanned" means scanning is off.
  // Not cached: `request` caches by its options as JSON, and FormData turns
  // into {}, so every file for a data source would share one cache entry.
  public checkResource(datasetId: string, file: File) {
    const formData = new FormData();
    formData.append("file", file, file.name);

    return requestNoCache<{ result: "clean" | "infected" | "unavailable" | "not-scanned" }>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/resource/check`,
      method: "POST",
      params: { datasetId: datasetId },
      data: formData,
    });
  }

  // `fileName` is the name the file was stored under: characters storage
  // doesn't accept are replaced with "_".
  // Not cached, for the same reason as checkResource.
  public addResource(datasetId: string, file: File) {
    const formData = new FormData();
    formData.append("file", file, file.name);

    return requestNoCache<{ fileName?: string }>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/resource`,
      method: "POST",
      params: { datasetId: datasetId },
      data: formData,
    });
  }

  public deleteResource(datasetId: string, filename: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      // Encoded, so a name with "#", "?" or "%" isn't cut short in the URL.
      url: `dataset/resource/${encodeURIComponent(filename)}`,
      method: "DELETE",
      params: { datasetId: datasetId },
    });
  }

  public downloadResource(datasetId: string, filename: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/resource/${encodeURIComponent(filename)}/download`,
      method: "GET",
      responseType: "blob",
      params: { datasetId: datasetId },
    });
  }

  public getPublicDatasets(searchText: string | undefined) {
    const params = new URLSearchParams();
    if (searchText) params.set("searchText", searchText);

    return request<Study[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/public/list",
      method: "GET",
      params,
    });
  }

  public createDatasetRelease(input: CreateHanaReleaseInput) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/release`,
      method: "POST",
      data: input,
    });
  }

  getPaConfigs(): Promise<PaConfig[]> {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `pa-config/metadata/list`,
      method: "GET",
    });
  }

  public getDatasetReleases(datasetId: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/release/list`,
      method: "GET",
      params: { datasetId: datasetId },
    });
  }

  public getDatasetTagConfigs() {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/tag/list`,
      method: "GET",
    });
  }

  public addDatasetTagConfig(tagConfig: DatasetTagConfig) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/tag`,
      method: "POST",
      data: tagConfig,
    });
  }

  public deleteDatasetTagConfig(name: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/tag/${name}`,
      method: "DELETE",
    });
  }

  public getDatasetAttributeConfigs() {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/attribute/list`,
      method: "GET",
    });
  }

  public addDatasetAttributeConfig(attributeConfig: DatasetAttributeConfig) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/attribute`,
      method: "POST",
      data: attributeConfig,
    });
  }

  public updateDatasetAttributeConfig(attributeConfig: DatasetAttributeConfig) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/attribute`,
      method: "PUT",
      data: attributeConfig,
    });
  }

  public deleteDatasetAttributeConfig(id: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `dataset/metadata-config/attribute/${id}`,
      method: "DELETE",
    });
  }

  public getPublicOverviewDescription() {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "config/public/overview-description",
      method: "GET",
    });
  }

  public getPublicHeaderImage() {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "config/public/header-image",
      method: "GET",
    });
  }

  public getConfigsByTypes(types: ConfigTypes[]) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "config/types",
      method: "GET",
      params: { types: JSON.stringify(types) },
    });
  }

  public getPublicConfigsByTypes(types: ConfigTypes[]) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "config/public/types",
      method: "GET",
      params: { types: JSON.stringify(types) },
    });
  }

  public insertOrUpdateConfigs(configs: Config[]) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "config",
      method: "PUT",
      data: JSON.stringify(configs),
    });
  }

  public updateConfig(config: Config) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: `config`,
      method: "PUT",
      data: config,
    });
  }

  public getStudiesFromRepo() {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "git-studies/studies",
      method: "GET",
    });
  }

  public getStudyStrategusJson(studyId: string) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "git-studies/study/strategus",
      method: "GET",
      params: { studyId },
    });
  }

  public getDashboardTemplatesFromRepo() {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "git-dashboards",
      method: "GET",
    });
  }

  public getDashboardCode(datasetId: string, type: string, name: string): Promise<ViewerCode> {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/dashboard-code",
      method: "GET",
      params: { datasetId, type, name },
    });
  }

  public upsertDashboardCode(dashboardCode: ViewerCode) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/dashboard-code",
      method: "PUT",
      data: dashboardCode,
    });
  }

  public getDatasetCodeQuery(datasetId: string, type: string, name: string, queryName: string): Promise<ViewerCodeQuery> {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/dashboard-code-query",
      method: "GET",
      params: { datasetId, type, name, queryName },
    });
  }

  public upsertDatasetCodeQuery(query: ViewerCodeQuery) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/dashboard-code-query",
      method: "PUT",
      data: query,
    });
  }

  public deleteDatasetCodeQuery(params: {
    datasetId: string;
    type: string;
    name: string;
    queryName: string;
  }) {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/dashboard-code-query",
      method: "DELETE",
      params,
    });
  }

  public getDashboardCodes(datasetId: string, type: string): Promise<ViewerCodeWithQueries[]> {
    return request({
      baseURL: SYSTEM_PORTAL_URL,
      url: "dataset/dashboard-codes",
      method: "GET",
      params: { datasetId, type },
    });
  }

  public listAiConfigs() {
    return request<AiConfig[]>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "ai-config",
      method: "GET",
    });
  }

  // Writes skip the 800 ms memoize: a repeated identical write (e.g. a second activate) must reach the server.
  public createAiConfig(data: AiConfigInput) {
    return requestNoCache<AiConfig>({
      baseURL: SYSTEM_PORTAL_URL,
      url: "ai-config",
      method: "POST",
      data,
    });
  }

  public updateAiConfig(id: number, data: AiConfigUpdateInput) {
    return requestNoCache<AiConfig>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `ai-config/${id}`,
      method: "PUT",
      data,
    });
  }

  public deleteAiConfig(id: number, newActiveId?: number) {
    return requestNoCache<{ id: number }>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `ai-config/${id}`,
      method: "DELETE",
      params: newActiveId === undefined ? undefined : { newActiveId },
    });
  }

  public activateAiConfig(id: number) {
    return requestNoCache<AiConfig>({
      baseURL: SYSTEM_PORTAL_URL,
      url: `ai-config/${id}/activate`,
      method: "POST",
    });
  }
}
