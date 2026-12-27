import { Injectable } from '@danet/core'
import { IDatasetFilterParamsDto } from '../types.d.ts'
import { DatasetRepository } from './repository/index.ts'
import { AnalyticsApi } from '../analytics/analytics.api.ts'

type DatasetSchemaRef = { databaseCode: string; cacheId: string | null; schemaName: string }

// analytics-svc only needs these fields; sending whole entities makes the request too large to forward.
const toSchemaRefs = (datasets: DatasetSchemaRef[]): DatasetSchemaRef[] =>
  datasets.map(({ databaseCode, cacheId, schemaName }) => ({ databaseCode, cacheId, schemaName }))

@Injectable()
export class DatasetFilterService {
  constructor(private readonly datasetRepo: DatasetRepository, private readonly analyticsApi: AnalyticsApi) {}

  async getFilterScopes() {
    const datasetsWithSchema = await this.datasetRepo
      .createQueryBuilder('dataset')
      .where('dataset.schemaName is not null')
      .getMany()
    return await this.analyticsApi.getFilterScopes(toSchemaRefs(datasetsWithSchema))
  }

  async getDatabaseSchemaFilterResults(
    filterParams: IDatasetFilterParamsDto,
    datasetsWithSchema: DatasetSchemaRef[]
  ) {
    return await this.analyticsApi.getDatabaseSchemaFilter(toSchemaRefs(datasetsWithSchema), filterParams)
  }
}
