import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Middleware,
  Param,
  Post,
  Put,
  Query,
} from "@danet/core";
import {
  DATASET_RESEARCHER_ROLE,
  DATASET_SYSTEM_ADMIN_ROLE,
} from "../common/const.ts";
import { RequestContextMiddleware } from "../common/request-context.middleware.ts";
import { IDataset } from "../types.d.ts";
import { DatasetCommandService } from "./command/dataset-command.service.ts";
import { DatasetFilterService } from "./dataset-filter.service.ts";
import { DatasetDetailMetadataUpdateDto } from "./dto/dataset-detail-metadata.update.dto.ts";
import {
  DatasetAttributeDto,
  DatasetDto,
  DatasetQueryDto,
  DatasetReleaseDto,
  DatasetSnapshotDto,
} from "./dto/index.ts";
import { DatasetQueryService } from "./query/dataset-query.service.ts";
import { RequestContextService } from "../common/request-context.service.ts";
import { WebApiSourceService } from "../webapi/webapi-source.service.ts";

@Middleware(RequestContextMiddleware)
@Controller("system-portal/dataset")
export class DatasetController {
  constructor(
    private readonly datasetQueryService: DatasetQueryService,
    private readonly datasetCommandService: DatasetCommandService,
    private readonly datasetFilterService: DatasetFilterService,
    private readonly webApiSourceService: WebApiSourceService,
    private readonly requestContextService: RequestContextService,
  ) {}

  @Get()
  async getDataset(@Query() queryParams: any): Promise<IDataset> {
    const { datasetId, tokenDatasetCode } = queryParams;
    if (datasetId) {
      return await this.datasetQueryService.getDataset({ id: datasetId });
    }
    if (tokenDatasetCode) {
      return await this.datasetQueryService.getDataset({ tokenDatasetCode });
    }
    console.error(`No datasetId or tokenDatasetCode provided ${JSON.stringify(queryParams)}`);
    throw new HttpException(400, "datasetId or tokenDatasetCode is required");
  }

  @Get("exist")
  async hasDataset(@Query() searchParams: any) {
    const dataset = await this.datasetQueryService.hasDataset(searchParams);
    const exist = !!dataset;
    return { exist };
  }

  @Get("list/systemadmin")
  async getSystemAdminDatasets(@Query() queryParams: DatasetQueryDto) {
    return await this.datasetQueryService.getDatasets({
      ...queryParams,
      role: DATASET_SYSTEM_ADMIN_ROLE,
    });
  }

  @Get("list/accessible")
  async getAccessibleDatasets() {
    return await this.datasetQueryService.getAccessibleDatasets();
  }

  @Get("list")
  async getResearcherDatasets(@Query() queryParams: DatasetQueryDto) {
    return await this.datasetQueryService.getDatasets({
      ...queryParams,
      role: DATASET_RESEARCHER_ROLE,
    });
  }

  @Get("filter-scopes")
  async getDatasetFilterScopes() {
    return await this.datasetFilterService.getFilterScopes();
  }

  @Put()
  async updateDatasetDetailMetadata(
    @Body() datasetDetailMetadataDto: DatasetDetailMetadataUpdateDto,
  ) {
    return await this.datasetCommandService.updateDatasetDetailMetadata(
      datasetDetailMetadataDto,
    );
  }

  @Post("snapshot")
  async createDatasetSnapshot(@Body() datasetSnapshotDto: DatasetSnapshotDto) {
    return await this.datasetCommandService.createDatasetSnapshot(
      datasetSnapshotDto,
    );
  }

  @Post()
  async createDataset(@Body() datasetDto: DatasetDto) {
    return await this.datasetCommandService.createDataset(datasetDto);
  }

  @Delete()
  async offboardDataset(@Query("datasetId") id: string) {
    return await this.datasetCommandService.offboardDataset(id);
  }

  @Put("attribute")
  async updateDatasetAttribute(
    @Body() datasetAttributeDto: DatasetAttributeDto,
  ) {
    return await this.datasetCommandService.updateDatasetAttribute(
      datasetAttributeDto,
    );
  }

  @Post("release")
  async createRelease(@Body() datasetReleaseDto: DatasetReleaseDto) {
    return await this.datasetCommandService.createRelease(datasetReleaseDto);
  }

  @Get("release/list")
  async getReleases(@Query("datasetId") datasetId: string) {
    return await this.datasetQueryService.getDatasetReleases(datasetId);
  }

  @Get("release/:id")
  async getReleaseById(@Param("id") id: number) {
    return await this.datasetQueryService.getDatasetReleaseById(id);
  }

  @Get("dashboard/:name")
  async getDashboardByName(@Param("name") name) {
    return await this.datasetQueryService.getDatasetDashboardByName(name);
  }

  @Get("dashboards/list")
  async getDashboards() {
    return await this.datasetQueryService.getDashboards();
  }

  @Get("dashboard-code")
  async getDatasetDashboardCode(
    @Query("datasetId") datasetId: string,
    @Query("type") type: string,
    @Query("name") name: string,
  ) {
    return await this.datasetQueryService.getDatasetCode(datasetId, type, name);
  }

  @Put("dashboard-code")
  async updateDatasetDashboardCode(
    @Body()
    datasetCodeDto: {
      datasetId: string;
      code: string;
      type: string;
      name: string;
      language?: string;
    },
  ) {
    return await this.datasetCommandService.updateDatasetDashboardCode(
      datasetCodeDto.datasetId,
      datasetCodeDto.code,
      datasetCodeDto.type,
      datasetCodeDto.name,
      datasetCodeDto.language,
    );
  }

  @Get("dashboard-code-query")
  async getDatasetCodeQuery(
    @Query("datasetId") datasetId: string,
    @Query("type") type: string,
    @Query("name") name: string,
    @Query("queryName") queryName: string,
  ) {
    return await this.datasetQueryService.getDatasetCodeQuery(
      datasetId,
      type,
      name,
      queryName,
    );
  }

  @Put("dashboard-code-query")
  async upsertDatasetCodeQuery(
    @Body()
    dto: {
      datasetId: string;
      type: string;
      name: string;
      queryName: string;
      sql: string;
    },
  ) {
    return await this.datasetCommandService.upsertDatasetCodeQuery(
      dto.datasetId,
      dto.type,
      dto.name,
      dto.queryName,
      dto.sql,
    );
  }

  @Delete("dashboard-code-query")
  async deleteDatasetCodeQuery(
    @Query("datasetId") datasetId: string,
    @Query("type") type: string,
    @Query("name") name: string,
    @Query("queryName") queryName: string,
  ) {
    return await this.datasetCommandService.deleteDatasetCodeQuery(
      datasetId,
      type,
      name,
      queryName,
    );
  }

  @Get("dashboard-codes")
  async getDatasetCodeWithQueries(
    @Query("datasetId") datasetId: string,
    @Query("type") type: string,
  ) {
    return await this.datasetQueryService.getDatasetCodeWithQueries(
      datasetId,
      type,
    );
  }

  @Put("update-database-code")
  async updateDatabaseCode(
    @Body() body: { datasetId: string; databaseCode: string },
  ) {
    return await this.datasetCommandService.updateDatabaseCode(
      body.datasetId,
      body.databaseCode,
    );
  }

  @Post(":id/transform-to-webapi")
  async transformToWebApi(@Param("id") id: string) {
    return await this.datasetCommandService.transformToWebApi(id);
  }

  // Rewrites the dataset's WebAPI source from the dataset row, which is the only
  // way to repair a source whose daimons WebAPI copied before the dataset was
  // complete. A source missing its Results daimon answers 500 on inclusion-rule
  // reports and cohort sampling while looking healthy everywhere else, and
  // nothing else re-registers one: creation and transform-to-webapi are the only
  // other writers, and an edit only re-syncs when it changes a daimon.
  // Idempotent, so it is safe to run against a healthy source.
  @Post(":id/sync-webapi-source")
  async syncWebApiSource(@Param("id") id: string) {
    return await this.datasetCommandService.syncWebApiSource(id);
  }

  // Lightweight cache-readiness poll. Callers that need a hot cache before
  // dispatching downstream work (DQD, DC, demo setup) should hit this until
  // `ready === true` rather than blocking inside the dataset POST.
  @Get(":id/cache-status")
  async getCacheStatus(@Param("id") id: string) {
    const authToken = this.requestContextService.getOriginalToken();
    const dataset = await this.datasetQueryService.getDataset({ id });
    return await this.webApiSourceService.getCacheStatus(
      dataset.id,
      authToken,
      dataset.cacheId ?? null,
    );
  }

  @Post(":id/refresh-cache")
  async refreshCache(@Param("id") id: string) {
    const authToken = this.requestContextService.getOriginalToken();
    const dataset = await this.datasetQueryService.getDataset({ id });
    if (!dataset?.schemaName) {
      throw new HttpException(400, "Dataset has no schema to cache");
    }
    // HANA has no DuckDB cache on any dataset type (queried directly instead), so
    // there is nothing for the Prefect flow to build. Reject explicitly rather than
    // starting a flow run that would write to the live HANA connection's alias.
    if (dataset.dialect === "hana") {
      throw new HttpException(400, "HANA datasets have no cache to refresh");
    }
    return await this.webApiSourceService.refreshCache(
      id,
      dataset.schemaName,
      authToken,
    );
  }
}
