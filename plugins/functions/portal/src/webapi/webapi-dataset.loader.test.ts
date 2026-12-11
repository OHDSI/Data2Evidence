import { describe, it } from '@std/testing/bdd'
import { assertEquals } from '@std/assert'
import { FindOperator } from 'npm:typeorm'
import { WebApiDatasetLoader } from './webapi-dataset.loader.ts'
import { DatasetDetail } from '../dataset/entity/dataset-detail.entity.ts'
import { DATAMART_CASES } from '../../../_shared/testing/webapi-datamart-cases.ts'

type Row = Record<string, unknown>

// Evaluates the subset of TypeORM find operators the loader uses (In, IsNull, Not).
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, cond]) => {
    const value = row[key] ?? null
    if (cond instanceof FindOperator) {
      if (cond.type === 'in') return (cond.value as unknown[]).includes(value)
      if (cond.type === 'isNull') return value === null
      if (cond.type === 'not') return !matches({ [key]: value }, { [key]: cond.child ?? cond.value })
      throw new Error(`Unhandled operator ${cond.type}`)
    }
    return value === cond
  })
}

function loaderOver(rows: Row[]) {
  const datasetRepo = {
    find: ({ where }: { where: Row }) => Promise.resolve(rows.filter((r) => matches(r, where))),
  }
  const detailRepo = { findOne: () => Promise.resolve(null) }
  const manager = {
    getRepository: (entity: unknown) => (entity === DatasetDetail ? detailRepo : datasetRepo),
  }
  return new WebApiDatasetLoader({ getDataSource: () => ({ manager }) } as never)
}

describe('WebApiDatasetLoader.listSyncTargets — data marts', () => {
  for (const c of DATAMART_CASES) {
    it(`${c.name}: listed=${c.ownsWebApiSource}, startCacheBuild=${!c.isDatamart}`, async () => {
      const rows = [c.dataset, ...(c.parent ? [c.parent] : [])].map((r) => ({ fhirDatasetId: null, ...r }))
      const targets = await loaderOver(rows).listSyncTargets()

      const target = targets.find((t) => t.dataset.id === c.dataset.id)
      assertEquals(!!target, c.ownsWebApiSource)
      if (target) assertEquals(target.startCacheBuild, !c.isDatamart)
    })
  }

  it('lists a webapi parent and its data mart once each', async () => {
    const parent = DATAMART_CASES[0].parent!
    const rows = [parent, DATAMART_CASES[0].dataset].map((r) => ({ fhirDatasetId: null, ...r }))
    const targets = await loaderOver(rows).listSyncTargets()

    assertEquals(
      targets.map((t) => [t.dataset.id, t.startCacheBuild]),
      [[parent.id, true], [DATAMART_CASES[0].dataset.id, false]],
    )
  })
})
