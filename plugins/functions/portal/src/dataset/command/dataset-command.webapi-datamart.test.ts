import { describe, it } from '@std/testing/bdd'
import { assertEquals, assertRejects } from '@std/assert'
import { BadRequestException } from '@danet/core'
import { DatasetCommandService } from './dataset-command.service.ts'
import { DATAMART_CASES } from '../../../../_shared/testing/webapi-datamart-cases.ts'

// A data mart is cut from a `webapi` dataset. It is registered as its own WebAPI
// source, but its cache is built only by the data-mart flow, so no WebAPI sync
// may start a cache build for it.

// getDbCredentialsByCode reads the Trex runtime global once and caches it.
;(globalThis as any).Trex = {
  databaseManager: () => ({
    getDatabaseCredentials: () => [{
      code: 'pg_db', host: 'db', port: 5432, name: 'alp', dialect: 'postgres',
      credentials: [{ username: 'u', password: 'p', userScope: 'Admin' }],
    }],
  }),
}

const BASE = {
  dialect: 'postgres',
  databaseCode: 'pg_db',
  schemaName: 'cdm',
  vocabSchemaName: 'cdm',
  resultsSchemaName: 'cdm_results',
  fhirDatasetId: null,
}

type Row = Record<string, any>

function buildService(rows: Row[]) {
  const byId = new Map<string, Row>(rows.map((r) => [r.id, { ...BASE, tokenDatasetCode: `tok_${r.id}`, ...r }]))
  const syncs: { id: string; startCacheBuild: unknown }[] = []
  const sourceDeletes: string[] = []
  const roles: unknown[][] = []
  const rowDeletes: string[] = []
  const rowShapeUpdates: unknown[] = []
  const updates: Row[] = []

  const entityMgr = {
    count: (_cls: unknown, { where }: any) =>
      Promise.resolve([...byId.values()].filter((r) => r.sourceDatasetId === where.sourceDatasetId).length),
    findOne: (_cls: unknown, { where }: any) => Promise.resolve(byId.get(where.id) ?? null),
    find: (_cls: unknown, { where }: any) =>
      Promise.resolve([...byId.values()].filter((r) => r.sourceDatasetId === where.sourceDatasetId)),
    delete: (_cls: unknown, criteria: any) => {
      rowDeletes.push(criteria.id ?? criteria)
      return Promise.resolve(undefined)
    },
    update: () => Promise.resolve(undefined),
    getRepository: () => ({
      delete: (id: string) => {
        rowDeletes.push(id)
        return Promise.resolve({ affected: byId.has(id) ? 1 : 0 })
      },
      findOne: () => Promise.resolve({ id: 'detail', name: 'DS' }),
      update: () => Promise.resolve(undefined),
    }),
  }

  const svc = new DatasetCommandService(
    { run: (fn: any, arg: any) => fn(entityMgr, arg) } as any,
    { getTenant: () => ({ id: 'tenant-1' }) } as any,
    {
      getDataset: (id: string) => Promise.resolve(byId.get(id) ?? null),
      updateDataset: (_m: any, _id: string, entity: Row) => {
        updates.push(entity)
        return Promise.resolve(undefined)
      },
      updateRowShape: (_m: any, id: string, fields: any) => {
        rowShapeUpdates.push({ id, ...fields })
        return Promise.resolve(undefined)
      },
    } as any,
    {} as any,
    { getDetail: (id: string) => Promise.resolve({ datasetId: id, name: `DS ${id}` }) } as any,
    { find: () => Promise.resolve([]) } as any,
    {
      getAttributeDto: () => Promise.resolve([]),
      deleteAttribute: () => Promise.resolve(undefined),
      insertAttribute: () => Promise.resolve(undefined),
    } as any,
    {
      getTags: () => Promise.resolve([]),
      deleteTag: () => Promise.resolve(undefined),
      insertTag: () => Promise.resolve(undefined),
    } as any,
    {} as any,
    {} as any,
    { getAuthToken: () => ({ sub: 'u' }), getOriginalToken: () => 'Bearer t' } as any,
    {
      syncSourceForDataset: (dataset: any, _d: any, _c: any, _t: any, options: any) => {
        syncs.push({ id: dataset.id, startCacheBuild: options.startCacheBuild })
        return Promise.resolve(undefined)
      },
      deleteSourceForDataset: (id: string) => {
        sourceDeletes.push(id)
        return Promise.resolve(undefined)
      },
    } as any,
    { attach: () => Promise.resolve(undefined) } as any,
    {
      ensureDatasetRole: (...args: unknown[]) => {
        roles.push(args)
        return Promise.resolve(undefined)
      },
      removeDatasetRole: () => Promise.resolve(undefined),
    } as any,
  )
  ;(svc as any).logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} }

  return { svc, syncs, sourceDeletes, roles, rowDeletes, rowShapeUpdates, updates, entityMgr }
}

function rowsFor(c: (typeof DATAMART_CASES)[number]): Row[] {
  return [c.dataset, ...(c.parent ? [c.parent] : [])]
}

describe('syncWebApiSource — data marts', () => {
  for (const c of DATAMART_CASES) {
    it(`${c.name}: synced=${c.ownsWebApiSource}, cache build=${c.ownsWebApiSource && !c.isDatamart}`, async () => {
      const { svc, syncs, roles } = buildService(rowsFor(c))

      const result = await svc.syncWebApiSource(c.dataset.id)

      assertEquals(result, { id: c.dataset.id, synced: c.ownsWebApiSource })
      assertEquals(syncs, c.ownsWebApiSource ? [{ id: c.dataset.id, startCacheBuild: !c.isDatamart }] : [])
      assertEquals(roles, c.isDatamart ? [[c.dataset.id, `tok_${c.dataset.id}`, 'webapi_datamart']] : [])
    })
  }

  it('still reports the source as synced when the role cannot be ensured', async () => {
    const { svc, syncs } = buildService(rowsFor(DATAMART_CASES[0]))
    ;(svc as any).userMgmtService = { ensureDatasetRole: () => Promise.reject(new Error('idp down')) }

    const result = await svc.syncWebApiSource(DATAMART_CASES[0].dataset.id)

    assertEquals(result.synced, true)
    assertEquals(syncs.length, 1)
  })

  it('a schema edit on a data mart re-syncs its source without a cache build', async () => {
    const c = DATAMART_CASES[0]
    const { svc, syncs } = buildService(rowsFor(c))

    await svc.updateDatasetDetailMetadata({
      id: c.dataset.id,
      type: 'webapi_datamart',
      tokenDatasetCode: `tok_${c.dataset.id}`,
      visibilityStatus: 'DEFAULT',
      fhirDatasetId: null,
      resultsSchemaName: 'other_results',
      detail: { name: 'DS' },
      tags: [],
      attributes: [],
    } as any)

    assertEquals(syncs, [{ id: c.dataset.id, startCacheBuild: false }])
  })
})

describe('updateDatasetDetailMetadata — the data mart type is fixed', () => {
  const [datamartCase] = DATAMART_CASES
  const edit = (id: string, fields: Row) =>
    ({ id, detail: { name: 'DS' }, tags: [], attributes: [], ...fields }) as any

  for (const type of ['omop', null, '']) {
    it(`refuses to change a data mart to ${JSON.stringify(type)}`, async () => {
      const { svc, updates } = buildService(rowsFor(datamartCase))

      await assertRejects(
        () => svc.updateDatasetDetailMetadata(edit(datamartCase.dataset.id, { type })),
        BadRequestException,
        'The dataset type cannot be changed',
      )
      assertEquals(updates, [])
    })
  }

  it('refuses to turn another dataset into a data mart', async () => {
    const { svc, updates } = buildService([{ id: 'plain', type: 'omop' }])

    await assertRejects(
      () => svc.updateDatasetDetailMetadata(edit('plain', { type: 'webapi_datamart' })),
      BadRequestException,
    )
    assertEquals(updates, [])
  })

  for (const [name, fields] of [['the same type', { type: 'webapi_datamart' }], ['no type', {}]] as const) {
    it(`saves an edit of a data mart that sends ${name}`, async () => {
      const { svc, updates } = buildService(rowsFor(datamartCase))

      await svc.updateDatasetDetailMetadata(edit(datamartCase.dataset.id, fields))

      assertEquals(updates.map((u) => u.type), ['webapi_datamart'])
    })
  }

  it('still changes the type between other values', async () => {
    const { svc, updates } = buildService([{ id: 'plain', type: 'omop' }])

    await svc.updateDatasetDetailMetadata(edit('plain', { type: 'non_omop' }))

    assertEquals(updates.map((u) => u.type), ['non_omop'])
  })
})

describe('offboardDataset — data marts', () => {
  const [datamartCase, legacyCase] = DATAMART_CASES

  it('deletes a webapi dataset with no data marts and removes its source', async () => {
    const { svc, rowDeletes, sourceDeletes } = buildService([datamartCase.parent!])

    await svc.offboardDataset(datamartCase.parent!.id)

    assertEquals(rowDeletes, [datamartCase.parent!.id])
    assertEquals(sourceDeletes, [datamartCase.parent!.id])
  })

  it('deletes a data mart and removes its WebAPI source', async () => {
    const { svc, rowDeletes, sourceDeletes } = buildService(rowsFor(datamartCase))

    await svc.offboardDataset(datamartCase.dataset.id)

    assertEquals(rowDeletes, [datamartCase.dataset.id])
    assertEquals(sourceDeletes, [datamartCase.dataset.id])
  })

  it('deletes a legacy child of a source dataset without touching WebAPI', async () => {
    const { svc, rowDeletes, sourceDeletes } = buildService(rowsFor(legacyCase))

    await svc.offboardDataset(legacyCase.dataset.id)

    assertEquals(rowDeletes, [legacyCase.dataset.id])
    assertEquals(sourceDeletes, [])
  })

  it('removes the dataset role of a mart whose parent is gone', async () => {
    const orphan = DATAMART_CASES.find((c) => c.isDatamart && !c.parent)!
    const { svc } = buildService(rowsFor(orphan))
    const roleDeletes: unknown[][] = []
    ;(svc as any).userMgmtService = {
      removeDatasetRole: (...a: unknown[]) => {
        roleDeletes.push(a)
        return Promise.resolve()
      },
    }

    await svc.offboardDataset(orphan.dataset.id)

    assertEquals(roleDeletes, [[orphan.dataset.id, `tok_${orphan.dataset.id}`]])
  })

  it('deletes a plain dataset without touching WebAPI', async () => {
    const { svc, sourceDeletes } = buildService([{ id: 'plain', type: 'omop', sourceDatasetId: null }])

    await svc.offboardDataset('plain')

    assertEquals(sourceDeletes, [])
  })

  it('still deletes a source dataset that has children', async () => {
    const { svc, rowDeletes } = buildService(rowsFor(legacyCase))

    await svc.offboardDataset(legacyCase.parent!.id)

    assertEquals(rowDeletes, [legacyCase.parent!.id])
  })
})

describe('transformToWebApi — webapi dataset with data marts', () => {
  it('is a no-op: no data mart is merged or deleted', async () => {
    const c = DATAMART_CASES[0]
    const parentId = '7b0a1f52-6c1e-4a7f-9b1e-2f6d4c1a9e01'
    const { svc, rowDeletes, rowShapeUpdates, syncs } = buildService([
      { ...c.parent!, id: parentId, cacheId: '_7b0a1f52_6c1e_4a7f_9b1e_2f6d4c1a9e01' },
      { ...c.dataset, sourceDatasetId: parentId },
    ])

    const result = await svc.transformToWebApi(parentId)

    assertEquals(result, { id: parentId, transformed: false, reason: 'already webapi-managed' })
    assertEquals(rowDeletes, [])
    assertEquals(rowShapeUpdates, [])
    assertEquals(syncs, [])
  })
})
