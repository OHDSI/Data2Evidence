import { Injectable } from '@danet/core'
import { IDatasetFilterParamsDto } from '../types.d.ts'
import { DatasetRepository } from './repository/index.ts'
import { AnalyticsApi } from '../analytics/analytics.api.ts'

@Injectable()
export class DatasetFilterService {
  constructor(private readonly datasetRepo: DatasetRepository, private readonly analyticsApi: AnalyticsApi) {}

  async getFilterScopes() {
    const datasetsWithSchema = await this.datasetRepo
      .createQueryBuilder('dataset')
      .where('dataset.schemaName is not null')
      .getMany()
    return await this.analyticsApi.getFilterScopes(datasetsWithSchema)
  }

  async getDatabaseSchemaFilterResults(
    filterParams: IDatasetFilterParamsDto,
    datasetsWithSchema: { databaseCode: string; cacheId: string | null; schemaName: string }[]
  ) {
    return await this.analyticsApi.getDatabaseSchemaFilter(datasetsWithSchema, filterParams)
  }
}
