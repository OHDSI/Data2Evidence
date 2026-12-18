import { describe, it } from '@std/testing/bdd'
import { assertEquals } from '@std/assert'
import { DatasetQueryService } from './dataset-query.service.ts'
import { DATAMART_CASES } from '../../../../_shared/testing/webapi-datamart-cases.ts'

// usermgmt, jobplugins and the Atlas UIs read ownsWebApiSource from the dataset
// responses instead of testing the type themselves, because a data mart is an
// `omop` row and only its parent's type tells it apart from a legacy child.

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
    find: ({ where }: { where: { id: { value: string[] } } }) =>
      Promise.resolve(rows.filter((r) => where.id.value.includes(r.id as string))),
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

function rowsFor(c: (typeof DATAMART_CASES)[number]): Row[] {
  return [{ ...c.dataset }, ...(c.parent ? [{ ...c.parent }] : [])]
}

describe('dataset responses carry ownsWebApiSource', () => {
  for (const c of DATAMART_CASES) {
    it(`getDataset — ${c.name}: ${c.ownsWebApiSource}`, async () => {
      const dto = await serviceOver(rowsFor(c)).getDataset({ id: c.dataset.id })
      assertEquals(dto.ownsWebApiSource, c.ownsWebApiSource)
    })

    it(`getDatasets — ${c.name}: ${c.ownsWebApiSource}`, async () => {
      const dtos = await serviceOver(rowsFor(c)).getDatasets({ role: 'systemAdmin' } as never)
      const dto = dtos.find((d: Row) => d.id === c.dataset.id) as Row
      assertEquals(dto.ownsWebApiSource, c.ownsWebApiSource)
    })
  }

  it('does not count a FHIR-backed webapi row as owning a source', async () => {
    const dto = await serviceOver([{ id: 'w', type: 'webapi', fhirDatasetId: 'f' }]).getDataset({ id: 'w' })
    assertEquals(dto.ownsWebApiSource, false)
  })

  it('selects fhirDatasetId on the researcher list and reports a FHIR-backed webapi row as not owning a source', async () => {
    const selected: string[][] = []
    const row = { id: 'w', type: 'webapi', fhirDatasetId: 'f' }
    const dtos = await serviceOver([row], selected).getDatasets({ role: 'researcher' } as never)
    assertEquals(selected.length, 1)
    assertEquals(selected[0].includes('dataset.fhirDatasetId'), true)
    assertEquals((dtos[0] as Row).ownsWebApiSource, false)
    // The single-dataset response already returns this field to every role (renamed by the
    // dataset-to-study key swap), so the list does too.
    assertEquals((dtos[0] as Row).fhirStudyId, 'f')
  })
})
