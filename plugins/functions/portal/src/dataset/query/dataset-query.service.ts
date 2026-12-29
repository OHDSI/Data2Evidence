import { HttpException, Injectable, SCOPE } from "@danet/core";
import { Brackets, In } from "npm:typeorm";
import { DATASET_SYSTEM_ADMIN_ROLE } from "../../common/const.ts";
import { RequestContextService } from "../../common/request-context.service.ts";
import { createLogger } from "../../logger.ts";
import { TenantService } from "../../tenant/tenant.service.ts";
import {
  IDataset,
  IDatasetQueryDto,
  IDatasetResponseDto,
  IDatasetSearchDto,
  ITenant,
} from "../../types.d.ts";
import { UserMgmtService } from "../../user-mgmt/user-mgmt.service.ts";
import { DatasetFilterService } from "../dataset-filter.service.ts";
import { Dataset } from "../entity/index.ts";
import { ownsWebApiSource } from "../entity/dataset.entity.ts";
import {
  DatasetCodeQueryRepository,
  DatasetCodeRepository,
  DatasetDashboardRepository,
  DatasetReleaseRepository,
  DatasetRepository,
} from "../repository/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SWAP_TO = {
  STUDY: ["dataset", "study"],
  DATASET: ["study", "dataset"],
};

@Injectable({ scope: SCOPE.REQUEST })
export class DatasetQueryService {
  private readonly userId: string;
  private readonly logger = createLogger(this.constructor.name);

  constructor(
    private readonly tenantService: TenantService,
    private readonly datasetRepo: DatasetRepository,
    private readonly releaseRepo: DatasetReleaseRepository,
    private readonly dashboardRepo: DatasetDashboardRepository,
    private readonly datasetCodeRepo: DatasetCodeRepository,
    private readonly datasetCodeQueryRepo: DatasetCodeQueryRepository,
    private readonly datasetFilterService: DatasetFilterService,
    private readonly userMgmtService: UserMgmtService,
    private readonly requestContextService: RequestContextService,
  ) {
    this.userId = this.requestContextService.getAuthToken()?.sub;
  }

  async hasDataset(searchParams: IDatasetSearchDto) {
    const where: Partial<Pick<Dataset, "tokenDatasetCode" | "databaseCode">> =
      {};
    if (searchParams?.tokenDatasetCode) {
      where.tokenDatasetCode = searchParams.tokenDatasetCode;
    }
    if (searchParams?.databaseCode) {
      where.databaseCode = searchParams.databaseCode;
    }
    if (Object.keys(where).length === 0) {
      throw new HttpException(
        400,
        "tokenDatasetCode or databaseCode is required",
      );
    }
    return await this.datasetRepo.findOne({ where });
  }

  async getDataset({
    id,
    tokenDatasetCode,
  }: {
    id?: string;
    tokenDatasetCode?: string;
  }): Promise<IDataset> {
    // fhirDatasetId is read for the ownsWebApiSource flag.
    const baseColumns = [
      ...this.getDatasetBaseColumns(),
      "dataset.fhirDatasetId",
    ];
    const lookupValue = id ?? tokenDatasetCode;

    if (!lookupValue) {
      throw new HttpException(
        400,
        "Dataset id or tokenDatasetCode is required",
      );
    }
    // Lookup supports UUID id, sanitized cache_id (analytics-svc passes this on
    // the CDM-version path), or tokenDatasetCode.
    const isUuid = UUID_PATTERN.test(lookupValue);
    const isCacheId =
      /^_?[0-9a-f]{8}_[0-9a-f]{4}_[0-9a-f]{4}_[0-9a-f]{4}_[0-9a-f]{12}$/i.test(
        lookupValue,
      );
    const whereClause = isUuid
      ? "dataset.id = :lookupValue"
      : isCacheId
        ? "dataset.cacheId = :lookupValue"
        : "dataset.tokenDatasetCode = :lookupValue";

    const dataset = await this.datasetRepo
      .createQueryBuilder("dataset")
      .leftJoin("dataset.datasetDetail", "datasetDetail")
      .leftJoin("dataset.dashboards", "dashboard")
      .leftJoin("dataset.tags", "tag")
      .leftJoin("dataset.attributes", "attribute")
      .leftJoin("attribute.attributeConfig", "attributeConfig")
      .where(whereClause, { lookupValue })
      .select(baseColumns)
      .addOrderBy("attribute.sequence", "ASC", "NULLS LAST")
      .getOne();

    if (!dataset) {
      throw new HttpException(
        404,
        `Dataset with identifier ${lookupValue} not found`,
      );
    } else if (!dataset.datasetDetail) {
      throw new HttpException(
        404,
        `Dataset detail with dataset identifier ${lookupValue} not found`,
      );
    }

    const tenant = this.tenantService.getTenant();
    const parentTypes = await this.getParentTypes([dataset]);
    const swapped = this.swapVariables(
      this.buildDatasetResponseDto(dataset, tenant, parentTypes),
      SWAP_TO.STUDY,
    );
    return swapped as IDataset;
  }

  async getDatasets(queryParams?: IDatasetQueryDto) {
    const { role, searchText, ...filterParams } = queryParams;
    const isResearcher = role === "researcher";
    const hasFilterParams = Object.keys(filterParams).length > 0;
    if (!isResearcher && hasFilterParams) {
      this.logger.error(
        `Non-researcher dataset query with filter params provided: ${JSON.stringify(filterParams)}`,
      );
      throw new HttpException(400, "Invalid request");
    }

    const query = this.datasetRepo
      .createQueryBuilder("dataset")
      .leftJoin("dataset.datasetDetail", "datasetDetail")
      .leftJoin("dataset.dashboards", "dashboard")
      .leftJoin("dataset.tags", "tag")
      .leftJoin("dataset.attributes", "attribute")
      .leftJoin("attribute.attributeConfig", "attributeConfig")
      .select(this.getDatasetsColumns(role));

    if (searchText) {
      const tsQuery = this.convertToTsqueryFormat(searchText);
      if (tsQuery) {
        query
          .setParameter("searchText", tsQuery)
          .andWhere(
            new Brackets((qb) => {
              qb.where(
                '"datasetDetail"."search_tsv" @@ to_tsquery(\'english\', :searchText)',
              ).orWhere(
                '"attribute"."search_tsv" @@ to_tsquery(\'english\', :searchText)',
              );
            }),
          )
          .orderBy(
            'ts_rank("datasetDetail"."search_tsv", to_tsquery(\'english\', :searchText))',
            "DESC",
          );
      }
    }

    if (isResearcher) {
      const datasetIds = await this.userMgmtService.getResearcherDatasetIds(
        this.userId,
      );
      query.andWhere(
        "(dataset.visibility_status = :hidden AND dataset.id = ANY(:datasetIds) OR dataset.visibility_status != :hidden)",
        { hidden: "HIDDEN", datasetIds },
      );
    }

    query.addOrderBy("attribute.sequence", "ASC", "NULLS LAST");

    const datasets = await query.getMany();
    const tenant = this.tenantService.getTenant();
    const parentTypes = await this.getParentTypes(datasets);

    let dbFilterResults;
    if (isResearcher && hasFilterParams) {
      dbFilterResults =
        await this.datasetFilterService.getDatabaseSchemaFilterResults(
          filterParams,
          datasets,
        );
      this.logger.debug(
        `Database schema filter results: ${JSON.stringify(dbFilterResults)}`,
      );
    }

    const datasetDtos = await datasets.reduce<Promise<IDatasetResponseDto[]>>(
      async (accP, dataset) => {
        const acc = await accP;
        const datasetDto = this.buildDatasetResponseDto(
          dataset,
          tenant,
          parentTypes,
        );

        const { databaseCode, schemaName, dataModel, ...rest } = datasetDto;
        const formattedDataModel = dataModel?.replace(/\s*\[.*?\]/, "").trim();
        if (!isResearcher) {
          acc.push(datasetDto);
        } else if (!hasFilterParams) {
          acc.push({
            dataModel: formattedDataModel,
            databaseCode,
            schemaName,
            ...rest,
          });
        } else if (databaseCode && Object.keys(dbFilterResults).length > 0) {
          const filterResults = dbFilterResults[databaseCode];
          if (
            filterResults &&
            filterResults[schemaName] &&
            filterResults[schemaName].isMatched
          ) {
            acc.push({
              ...rest,
              databaseCode,
              schemaName,
              totalSubjects: filterResults[schemaName].totalSubjects,
              dataModel: formattedDataModel,
            });
          }
        }
        return acc;
      },
      Promise.resolve([]),
    );

    return datasetDtos.map((datasetDto) =>
      this.swapVariables(datasetDto, SWAP_TO.STUDY),
    );
  }

  async getAccessibleDatasets() {
    const datasets = (await this.getDatasets({
      role: DATASET_SYSTEM_ADMIN_ROLE,
    })) as (IDataset & { visibilityStatus: string })[];
    const grantedIds = new Set<string>(
      (await this.userMgmtService.getResearcherDatasetIds(this.userId)) ?? [],
    );
    return datasets.filter(
      (dataset) =>
        dataset.visibilityStatus === "PUBLIC" || grantedIds.has(dataset.id),
    );
  }

  private getDatasetBaseColumns() {
    return [
      "dataset.id",
      "dataset.schemaOption",
      "dataset.dialect",
      "dataset.databaseCode",
      "dataset.cacheId",
      "dataset.schemaName",
      "dataset.vocabSchemaName",
      "dataset.resultsSchemaName",
      "dataset.flowParameters",
      "dataset.sourceDatasetId",
      "dataset.dataModel",
      "dataset.plugin",
      "dataset.paConfigId",
      "dataset.type",
      "dataset.tokenDatasetCode",
      "datasetDetail.name",
      "datasetDetail.description",
      "datasetDetail.summary",
      "datasetDetail.showRequestAccess",
      "attribute.attributeId",
      "attribute.value",
      "attribute.sequence",
      "attributeConfig.name",
      "attributeConfig.dataType",
      "attributeConfig.isDisplayed",
      "tag.id",
      "tag.name",
      "dashboard.id",
      "dashboard.name",
      "dashboard.url",
      "dashboard.basePath",
    ];
  }

  private getDatasetsColumns(role?: string) {
    const baseColumns = [
      ...this.getDatasetBaseColumns(),
      "dataset.tokenDatasetCode",
      "dataset.fhirDatasetId", // ownsWebApiSource is computed from it
    ];
    if (role === "systemAdmin") {
      return baseColumns.concat([
        "dataset.type",
        "dataset.visibilityStatus",
      ]);
    }
    return baseColumns;
  }

  async getDatasetReleases(datasetId: string) {
    if (!datasetId || !UUID_PATTERN.test(datasetId)) {
      throw new HttpException(400, "datasetId must be a valid UUID");
    }
    const releases = await this.releaseRepo
      .createQueryBuilder("dataset_release")
      .where("dataset_release.datasetId = :datasetId", { datasetId })
      .getMany();

    return releases.map((release) => {
      return {
        id: release.id,
        name: release.name,
        releaseDate: new Date(release.releaseDate)
          .toISOString()
          .substring(0, 10),
      };
    });
  }

  async getDatasetReleaseById(id: number | string) {
    const releaseId = Number(id);
    // dataset_release.id is a Postgres integer (serial)
    if (!/^\d+$/.test(String(id)) || releaseId > 2147483647) {
      throw new HttpException(400, "Release id must be an integer");
    }
    const release = await this.releaseRepo
      .createQueryBuilder("dataset_release")
      .where("dataset_release.id = :id", { id: releaseId })
      .getOne();
    if (!release) {
      throw new HttpException(404, `Release ${releaseId} not found`);
    }

    return {
      id: release.id,
      name: release.name,
      datasetId: release.datasetId,
      releaseDate: release.releaseDate,
    };
  }

  async getDashboards() {
    return await this.dashboardRepo
      .createQueryBuilder("dataset_dashboard")
      .getMany();
  }

  async getDatasetDashboardByName(name: string) {
    const formattedName = name.replace(/-/g, " ");
    const dashboard = await this.dashboardRepo
      .createQueryBuilder("dataset_dashboard")
      .where("dataset_dashboard.name = :name", { name: formattedName })
      .getOne();

    return {
      id: dashboard?.id,
      name: dashboard?.name,
      url: dashboard?.url,
    };
  }

  async getDatasetCode(datasetId: string, type: string, name: string) {
    const datasetCode = await this.datasetCodeRepo.getDatasetCode(
      datasetId,
      type,
      name,
    );

    if (!datasetCode) {
      throw new HttpException(
        404,
        `Dataset code of type ${type} for dataset id ${datasetId} not found`,
      );
    }

    return {
      datasetId: datasetCode.datasetId,
      code: datasetCode.code,
      type: datasetCode.type,
      name: datasetCode.name,
    };
  }

  async getDatasetCodeQuery(
    datasetId: string,
    type: string,
    name: string,
    queryName: string,
  ) {
    const datasetCodeQuery =
      await this.datasetCodeQueryRepo.getDatasetCodeQuery(
        datasetId,
        type,
        name,
        queryName,
      );

    if (!datasetCodeQuery) {
      throw new HttpException(
        404,
        `Dataset code query for dataset id ${datasetId}, type ${type}, name ${name}, queryName ${queryName} not found`,
      );
    }

    return {
      id: datasetCodeQuery.id,
      datasetId: datasetCodeQuery.datasetId,
      type: datasetCodeQuery.type,
      name: datasetCodeQuery.name,
      queryName: datasetCodeQuery.queryName,
      sql: datasetCodeQuery.sql,
    };
  }

  async getDatasetCodeWithQueries(datasetId: string, type: string) {
    const datasetCodes = await this.datasetCodeRepo.getDatasetCodesByType(
      datasetId,
      type,
    );

    if (!datasetCodes.length) {
      return [];
    }

    const codeQueries =
      await this.datasetCodeQueryRepo.getDatasetCodeQueriesByType(
        datasetId,
        type,
      );

    return datasetCodes.map((code) => ({
      datasetId: code.datasetId,
      name: code.name,
      code: code.code,
      type: code.type,
      language: code.language,
      queries: codeQueries
        .filter((q) => q.name === code.name)
        .map((q) => ({
          name: q.name,
          queryName: q.queryName,
          sql: q.sql,
        })),
    }));
  }

  // Parent type by parent id, for the rows that have a source_dataset_id. The
  // parent is looked up by id, so it counts even when the caller cannot list it.
  private async getParentTypes(
    datasets: Dataset[],
  ): Promise<Map<string, string>> {
    const parentIds = [
      ...new Set(datasets.map((d) => d.sourceDatasetId).filter(Boolean)),
    ];
    if (parentIds.length === 0) return new Map();
    const parents = await this.datasetRepo.find({
      where: { id: In(parentIds) },
      select: ["id", "type"],
    });
    return new Map(parents.map((p) => [p.id, p.type]));
  }

  buildDatasetResponseDto(
    dataset: Dataset,
    tenant: ITenant,
    parentTypes: Map<string, string> = new Map(),
  ): IDatasetResponseDto {
    const { databaseCode, flowParameters, ...entity } = dataset;
    const parentType = parentTypes.get(dataset.sourceDatasetId);
    return {
      // TODO: Remove on 16 February 2024
      databaseName: databaseCode,
      databaseCode,
      ...entity,
      flowParameters,
      tenant,
      ownsWebApiSource: ownsWebApiSource(
        dataset,
        parentType ? { type: parentType } : null,
      ),
    };
  }

  private swapVariables<T>(object, swapPair: string[]) {
    const from = swapPair[0];
    const to = swapPair[1];
    const fromCapitalised = from.charAt(0).toUpperCase() + from.slice(1);
    for (const key in object) {
      if (key.includes(from)) {
        const newKey = key.replace(from, to);
        object[newKey] = object[key];
        delete object[key];
      } else if (key.includes(fromCapitalised)) {
        const toCapitalised = to.charAt(0).toUpperCase() + to.slice(1);
        const newKey = key.replace(fromCapitalised, toCapitalised);
        object[newKey] = object[key];
        delete object[key];
      }
    }
    return <T>object;
  }

  private convertToTsqueryFormat(input: string) {
    const normalizedInput = input.replace(/\s+/g, " ");
    const terms = normalizedInput.split(" ").filter((term) => term.length > 0);
    return terms.map((t) => `${t}:*`).join(" | ");
  }
}
