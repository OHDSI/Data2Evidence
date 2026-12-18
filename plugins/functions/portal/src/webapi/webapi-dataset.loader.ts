import { Inject, Injectable } from '@danet/core'
import { In, IsNull, Not, type Repository } from 'npm:typeorm'
import type { PostgresService } from '../database/postgres.service.ts'
import { Dataset } from '../dataset/entity/index.ts'
import { WEBAPI_SOURCE_DATASET_TYPES, isWebApiDatamart } from '../dataset/entity/dataset.entity.ts'
import { DatasetDetail } from '../dataset/entity/dataset-detail.entity.ts'
import { getDbCredentialsByCode } from '../env.ts'
import { IDbCredentials } from './types.ts'

export interface WebApiSyncTarget {
  dataset: Dataset
  detail: DatasetDetail
  credentials: IDbCredentials | null
  // False for a data mart, whose cache only the data-mart flow builds.
  startCacheBuild: boolean
}

// The datasets that own a WebAPI source, chosen the way
// DatasetCommandService.syncDatasetToWebApi chooses them.
@Injectable()
export class WebApiDatasetLoader {
  // The 'DATABASE' literal (see database/module.ts) keeps postgres.service.ts,
  // which reads PG__SSL at import time, out of the webapi unit tests.
  constructor(@Inject('DATABASE') private readonly postgresService: PostgresService) {}

  async listSyncTargets(): Promise<WebApiSyncTarget[]> {
    const manager = this.postgresService.getDataSource().manager
    const repo = manager.getRepository(Dataset)
    const datasets = await repo.find({
      where: { type: In([...WEBAPI_SOURCE_DATASET_TYPES]), fhirDatasetId: IsNull() },
    })
    const datamarts = await this.listDatamarts(repo)
    const targets: WebApiSyncTarget[] = []
    for (const dataset of [...datasets, ...datamarts]) {
      const detail = await manager.getRepository(DatasetDetail).findOne({ where: { datasetId: dataset.id } })
      targets.push({
        dataset,
        detail: detail ?? ({ name: dataset.id } as DatasetDetail),
        credentials: getDbCredentialsByCode(dataset.databaseCode),
        startCacheBuild: !datamarts.includes(dataset),
      })
    }
    return targets
  }

  private async listDatamarts(repo: Repository<Dataset>): Promise<Dataset[]> {
    const children = await repo.find({
      where: { type: 'omop', sourceDatasetId: Not(IsNull()), fhirDatasetId: IsNull() },
    })
    if (children.length === 0) return []
    const parents = await repo.find({ where: { id: In([...new Set(children.map((c) => c.sourceDatasetId))]) } })
    const parentById = new Map(parents.map((p) => [p.id, p]))
    return children.filter((c) => isWebApiDatamart(c, parentById.get(c.sourceDatasetId)))
  }
}
