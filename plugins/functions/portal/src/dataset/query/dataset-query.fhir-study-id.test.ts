import { describe, it } from '@std/testing/bdd'
import { assertEquals } from '@std/assert'
import { DatasetQueryService } from './dataset-query.service.ts'

// The Atlas UIs decide whether a dataset is its own WebAPI source from `type`
// and `fhirStudyId` (the response name of fhirDatasetId), so every role needs both.

type Row = Record<string, unknown>

function serviceOver(rows: Row[], selected: string[][] = []) {
  const asEntity = (r: Row): Row => ({ dataModel: 'omop5-4', datasetDetail: { name: String(r.id) }, ...r })
  let lookup: string | undefined
  const builder: Record<string, unknown> = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'getOne') return () => Promise.resolve(rows.map(asEntity).find((r) => r.id === lookup))
      if (prop === 'getMany') return () => Promise.resolve(rows.map(asEntity))
      if (prop === 'where') {
        return (_sql: string, params: { lookupValue: string }) => {
          lookup = params.lookupValue
          return builder
        }
      }
      if (prop === 'select') {
        return (cols: string[]) => {
          selected.push(cols)
          return builder
        }
      }
      return () => builder
    },
  })
  const datasetRepo = {
    createQueryBuilder: () => builder,
  }
  return new DatasetQueryService(
    { getTenant: () => ({ id: 't', name: 'T' }) } as never,
    datasetRepo as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { getResearcherDatasetIds: () => Promise.resolve([]) } as never,
    { getAuthToken: () => ({ sub: 'u' }) } as never,
  )
}

describe('dataset responses carry what the Atlas UIs need to find WebAPI sources', () => {
  const row = { id: 'w', type: 'webapi', fhirDatasetId: 'f' }
  const reads: [string, (s: DatasetQueryService) => Promise<unknown>][] = [
    ['getDataset', (s) => s.getDataset({ id: 'w' })],
    ['researcher list', async (s) => (await s.getDatasets({ role: 'researcher' } as never))[0]],
    ['system admin list', async (s) => (await s.getDatasets({ role: 'systemAdmin' } as never))[0]],
  ]

  for (const [name, read] of reads) {
    it(name, async () => {
      const selected: string[][] = []
      const dto = await read(serviceOver([row], selected)) as Row
      assertEquals(selected.length, 1)
      assertEquals(selected[0].includes('dataset.type'), true)
      assertEquals(selected[0].includes('dataset.fhirDatasetId'), true)
      assertEquals(dto.type, 'webapi')
      assertEquals(dto.fhirStudyId, 'f')
    })
  }
})
