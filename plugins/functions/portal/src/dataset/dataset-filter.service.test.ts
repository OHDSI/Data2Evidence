import { assertEquals } from '@std/assert'
import { DatasetFilterService } from './dataset-filter.service.ts'

const fullDataset = {
  id: 'd1',
  databaseCode: 'db1',
  cacheId: 'cache1',
  schemaName: 'cdm',
  vocabSchemaName: 'vocab',
  attributes: [{ attributeId: 'a', value: 'x'.repeat(1000) }],
  tags: [{ name: 't' }]
}
const schemaRef = { databaseCode: 'db1', cacheId: 'cache1', schemaName: 'cdm' }

function createService() {
  const sent: unknown[] = []
  const datasetRepo = {
    createQueryBuilder: () => ({
      where: () => ({ getMany: () => Promise.resolve([fullDataset]) })
    })
  }
  const analyticsApi = {
    getFilterScopes: (datasets: unknown) => {
      sent.push(datasets)
      return Promise.resolve({})
    },
    getDatabaseSchemaFilter: (datasets: unknown) => {
      sent.push(datasets)
      return Promise.resolve({})
    }
  }
  return { service: new DatasetFilterService(datasetRepo as never, analyticsApi as never), sent }
}

Deno.test('getFilterScopes sends only the schema fields of each dataset', async () => {
  const { service, sent } = createService()
  await service.getFilterScopes()
  assertEquals(sent, [[schemaRef]])
})

Deno.test('getDatabaseSchemaFilterResults sends only the schema fields of each dataset', async () => {
  const { service, sent } = createService()
  await service.getDatabaseSchemaFilterResults({} as never, [fullDataset])
  assertEquals(sent, [[schemaRef]])
})
