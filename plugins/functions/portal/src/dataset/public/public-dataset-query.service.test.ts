import { describe, it } from '@std/testing/bdd'
import { assertEquals } from '@std/assert'
import { PublicDatasetQueryService } from './public-dataset-query.service.ts'

// A No CDM dataset can be PUBLIC and has no data model. One such row must not
// break the whole public list.

function buildService(rows: any[]) {
  const query: any = {}
  for (const m of ['leftJoin', 'where', 'select', 'setParameter', 'andWhere', 'orderBy']) {
    query[m] = () => query
  }
  query.getMany = () => Promise.resolve(rows)
  const datasetRepo = { createQueryBuilder: () => query }
  const tenantService = { getTenant: () => ({ id: 'tenant-1', name: 'Tenant' }) }
  return new PublicDatasetQueryService(tenantService as any, datasetRepo as any)
}

describe('PublicDatasetQueryService.getDatasets', () => {
  it('lists a No CDM dataset with no data model next to a CDM dataset', async () => {
    const svc = buildService([
      { id: 'cdm-1', tokenDatasetCode: 'cdm', dataModel: 'omop5-4 [omop_cdm_plugin]' },
      { id: 'nocdm-1', tokenDatasetCode: 'nocdm', dataModel: null },
    ])

    const result = await svc.getDatasets({} as any)

    assertEquals(result.length, 2)
    assertEquals(result[0].dataModel, 'omop5-4')
    assertEquals(result[1].dataModel, undefined)
  })
})
