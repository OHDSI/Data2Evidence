import { describe, it } from '@std/testing/bdd'
import { assertEquals, assertRejects } from '@std/assert'
import { DatasetCommandService } from './dataset-command.service.ts'

// A HANA dataset has no cache snapshot to merge: converting it to WebAPI only
// changes its type, after which the row is registered as a WebAPI source.

const DATASET_ID = '7b0a1f52-6c1e-4a7f-9b1e-2f6d4c1a9e01'

function buildService(stored: Record<string, unknown>) {
  const typeUpdates: any[] = []
  const deleted: any[] = []
  const synced: any[] = []
  const roles: any[] = []
  const attached: any[] = []

  const row = { id: DATASET_ID, sourceDatasetId: null, tokenDatasetCode: 'tok_hana', ...stored }
  const entityMgr = {
    findOne: () => Promise.resolve(row),
    find: () => Promise.resolve([]),
    delete: (...args: any[]) => {
      deleted.push(args)
      return Promise.resolve(undefined)
    },
  } as any

  const svc = new DatasetCommandService(
    { run: (fn: any, arg: any) => fn(entityMgr, arg) } as any,
    { getTenant: () => ({ id: 'tenant-1' }) } as any,
    {
      getDataset: () => Promise.resolve(Object.assign({ ...row, type: 'webapi' }, ...typeUpdates)),
      updateRowShape: (_m: any, id: string, fields: any) => {
        typeUpdates.push({ id, ...fields })
        return Promise.resolve(undefined)
      },
    } as any,
    {} as any,
    { getDetail: () => Promise.resolve({ datasetId: DATASET_ID, name: 'HANA DS' }) } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { getAuthToken: () => ({ sub: 'u' }), getOriginalToken: () => 'Bearer t' } as any,
    {} as any,
    {
      attach: (args: any) => {
        attached.push(args)
        return Promise.resolve(undefined)
      },
    } as any,
    {
      ensureDatasetRole: (...args: any[]) => {
        roles.push(args)
        return Promise.resolve(undefined)
      },
    } as any,
  )
  ;(svc as any).syncDatasetToWebApi = (info: any) => {
    synced.push(info)
    return Promise.resolve(undefined)
  }

  return { svc, typeUpdates, deleted, synced, roles, attached }
}

describe('transformToWebApi — HANA datasets', () => {
  it('converts a hana__omop dataset in place and registers it with WebAPI', async () => {
    const { svc, typeUpdates, deleted, synced, roles, attached } = buildService({
      dialect: 'hana',
      type: 'hana__omop',
      databaseCode: 'hana_db',
      cacheId: 'hana_db',
    })

    const result = await svc.transformToWebApi(DATASET_ID)

    assertEquals(result, { id: DATASET_ID, transformed: true })
    assertEquals(typeUpdates, [{ id: DATASET_ID, type: 'webapi' }])
    assertEquals(deleted, [])
    assertEquals(roles, [[DATASET_ID, 'tok_hana', 'webapi']])
    assertEquals(synced.length, 1)
    assertEquals(synced[0].type, 'webapi')
    assertEquals(synced[0].dialect, 'hana')
    assertEquals(attached, [{ cacheIds: ['hana_db'], connectionIds: ['hana_db'] }])
    assertEquals(synced[0].cacheId, 'hana_db')
  })

  it('reports a HANA dataset that is already webapi as a no-op', async () => {
    const { svc, typeUpdates, synced, attached } = buildService({ dialect: 'hana', type: 'webapi' })

    const result = await svc.transformToWebApi(DATASET_ID)

    assertEquals(result.transformed, false)
    assertEquals(typeUpdates, [])
    assertEquals(synced, [])
    assertEquals(attached, [])
  })

  it('rejects a non-OMOP HANA dataset', async () => {
    const { svc, typeUpdates } = buildService({ dialect: 'hana', type: 'hana__non_omop' })

    await assertRejects(() => svc.transformToWebApi(DATASET_ID), Error, 'only OMOP HANA')
    assertEquals(typeUpdates, [])
  })
})

const WEBAPI_CACHE_ID = '_7b0a1f52_6c1e_4a7f_9b1e_2f6d4c1a9e01'

function withEntityMgr(svc: any, row: Record<string, unknown>, snapshots: unknown[]) {
  svc.logger = { info: () => {}, warn: () => {}, error: () => {} }
  svc.transactionRunner = {
    run: (fn: any) =>
      fn({
        findOne: () => Promise.resolve({ id: DATASET_ID, sourceDatasetId: null, ...row }),
        find: (cls: any) => Promise.resolve(cls.name === 'Dataset' ? snapshots : []),
        update: () => Promise.resolve(undefined),
        delete: () => Promise.resolve(undefined),
      }),
  }
}

describe('transformToWebApi — cache datasets', () => {
  it('points cache_id at the per-dataset catalog and attaches it before the WebAPI sync', async () => {
    const order: string[] = []
    const stored = { dialect: 'postgres', type: 'source', databaseCode: 'pg_db', cacheId: 'pg_db' }
    const { svc, attached, synced, typeUpdates } = buildService(stored)
    withEntityMgr(svc, stored, [{ id: 'snap-1', sourceDatasetId: DATASET_ID }])
    const attach = (svc as any).trexApiService.attach
    ;(svc as any).trexApiService.attach = (args: any) => {
      order.push('attach')
      return attach(args)
    }
    const sync = (svc as any).syncDatasetToWebApi
    ;(svc as any).syncDatasetToWebApi = (info: any) => {
      order.push('sync')
      return sync(info)
    }

    const result = await svc.transformToWebApi(DATASET_ID)

    assertEquals(result, { id: DATASET_ID, transformed: true })
    assertEquals(typeUpdates, [
      { id: DATASET_ID, visibilityStatus: 'DEFAULT', type: 'webapi', cacheId: WEBAPI_CACHE_ID },
    ])
    assertEquals(attached, [{ cacheIds: [WEBAPI_CACHE_ID], connectionIds: ['pg_db'] }])
    assertEquals(synced[0].cacheId, WEBAPI_CACHE_ID)
    assertEquals(order, ['attach', 'sync'])
  })

  it('repairs the cache_id of an already-converted dataset and rebuilds its cache', async () => {
    const stored = { dialect: 'postgres', type: 'webapi', databaseCode: 'pg_db', cacheId: 'pg_db' }
    const { svc, attached, synced, typeUpdates, roles } = buildService(stored)
    withEntityMgr(svc, stored, [])

    const result = await svc.transformToWebApi(DATASET_ID)

    assertEquals(result, {
      id: DATASET_ID,
      transformed: false,
      reason: 'already webapi-managed; cache_id repaired',
    })
    assertEquals(typeUpdates, [{ id: DATASET_ID, cacheId: WEBAPI_CACHE_ID }])
    assertEquals(roles, [])
    assertEquals(attached, [{ cacheIds: [WEBAPI_CACHE_ID], connectionIds: ['pg_db'] }])
    assertEquals(synced[0].cacheId, WEBAPI_CACHE_ID)
  })

  it('leaves a converted dataset whose cache_id is already correct alone', async () => {
    const stored = { dialect: 'postgres', type: 'webapi', databaseCode: 'pg_db', cacheId: WEBAPI_CACHE_ID }
    const { svc, attached, synced, typeUpdates } = buildService(stored)
    withEntityMgr(svc, stored, [])

    const result = await svc.transformToWebApi(DATASET_ID)

    assertEquals(result, { id: DATASET_ID, transformed: false, reason: 'already webapi-managed' })
    assertEquals(typeUpdates, [])
    assertEquals(attached, [])
    assertEquals(synced, [])
  })
})
