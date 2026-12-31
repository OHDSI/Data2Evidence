import { describe, it } from '@std/testing/bdd'
import { BadRequestException } from '@danet/core'
import { assertEquals, assertRejects, assertThrows } from '@std/assert'
import { DatasetCommandService, normalizeDatasetDetail } from './dataset-command.service.ts'
import { sanitizeIdForCacheId } from '../entity/dataset.entity.ts'

// Issue #2877 — cache_id assignment on the dataset write paths.
//
// These exercise the two things the entity-level tests cannot:
//   1. that the value PERSISTED to cache_id and the value handed to trex /attach agree
//      (they were computed by two hand-maintained copies of the rule and could drift), and
//   2. that a cache dataset (snapshot) gets its OWN catalog rather than inheriting the
//      source row's cache_id — which, now that a source row holds databaseCode, would
//      otherwise point the cache build at the source connection's catalog.

const SOURCE_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const SNAPSHOT_ID = 'ab2504e0-4f89-11d3-9a0c-0305e82c9999'

interface Harness {
  svc: DatasetCommandService
  inserted: any[]
  attachCalls: any[]
  deleted: string[]
}

function buildService(sourceDataset?: any, attachError?: Error): Harness {
  const inserted: any[] = []
  const attachCalls: any[] = []
  const deleted: string[] = []

  const entityMgr = {} as any
  const transactionRunner = {
    // deno-lint-ignore no-explicit-any
    run: (fn: any, arg: any) => fn(entityMgr, arg),
  }
  const datasetRepo = {
    // `create` is TypeORM's plain-object -> entity hydrator; a shallow copy is faithful
    // enough here because insertDataset (which we assert on) bypasses entity hooks anyway.
    create: (obj: any) => ({ ...obj }),
    insertDataset: (_mgr: any, entity: any) => {
      inserted.push(entity)
      return Promise.resolve(entity)
    },
    deleteDataset: (_mgr: any, id: string) => {
      deleted.push(id)
      return Promise.resolve({ id })
    },
    getDataset: (_id: string) => Promise.resolve(sourceDataset),
  }
  const detailRepo = {
    create: (obj: any) => ({ ...obj }),
    insertDetail: () => Promise.resolve(undefined),
    getDetail: () => Promise.resolve({ id: 'detail-1', name: 'Source DS' }),
  }
  const dashboardRepo = { create: (obj: any) => ({ ...obj }), insertDashboard: () => Promise.resolve(undefined) }
  const attributeRepo = {
    create: (obj: any) => ({ ...obj }),
    createAttribute: (datasetId: string, attr: any) => ({ datasetId, ...attr }),
    insertAttribute: () => Promise.resolve(undefined),
    getAttributeDto: () => Promise.resolve([]),
  }
  const tagRepo = {
    create: (obj: any) => ({ ...obj }),
    insertTag: () => Promise.resolve(undefined),
    getTags: () => Promise.resolve([]),
  }
  const requestContextService = {
    getAuthToken: () => ({ sub: 'user-1' }),
    getOriginalToken: () => 'Bearer token',
  }
  const trexApiService = {
    attach: (args: any) => {
      attachCalls.push(args)
      return attachError ? Promise.reject(attachError) : Promise.resolve(undefined)
    },
  }

  const svc = new DatasetCommandService(
    transactionRunner as any,
    { getTenant: () => ({ id: 'tenant-1' }) } as any,
    datasetRepo as any,
    { getReleaseByDatasetIdAndName: () => Promise.resolve([]) } as any,
    detailRepo as any,
    dashboardRepo as any,
    attributeRepo as any,
    tagRepo as any,
    { getDatasetCode: () => Promise.resolve(null) } as any,
    { upsertDatasetCodeQuery: () => Promise.resolve(undefined) } as any,
    requestContextService as any,
    { syncSourceForDataset: () => Promise.resolve(undefined) } as any,
    trexApiService as any,
    { ensureDatasetRole: () => Promise.resolve(undefined) } as any,
  )

  return { svc, inserted, attachCalls, deleted }
}

function datasetDto(overrides: Record<string, unknown> = {}) {
  return {
    id: SOURCE_ID,
    type: 'source',
    schemaOption: 'existing_cdm',
    tenantId: 'tenant-1',
    databaseCode: 'pg_db',
    cacheId: null,
    dialect: 'postgres',
    schemaName: 'cdm',
    vocabSchemaName: 'vocab',
    resultsSchemaName: 'results',
    dataModel: 'omop',
    paConfigId: 'pa-1',
    tokenDatasetCode: 'tok_1',
    detail: { name: 'Source DS' },
    dashboards: [],
    attributes: [],
    tags: [],
    ...overrides,
  } as any
}

describe('createDataset — cache_id assignment', () => {
  it('persists a No CDM dataset without connection, schema, PA config, or cache fields', async () => {
    const { svc, inserted, attachCalls } = buildService()

    await svc.createDataset(datasetDto({ schemaOption: 'no_cdm' }))

    assertEquals(inserted.length, 1)
    assertEquals(inserted[0].schemaOption, 'no_cdm')
    assertEquals(inserted[0].databaseCode, null)
    assertEquals(inserted[0].dialect, null)
    assertEquals(inserted[0].schemaName, null)
    assertEquals(inserted[0].vocabSchemaName, null)
    assertEquals(inserted[0].resultsSchemaName, null)
    assertEquals(inserted[0].paConfigId, null)
    assertEquals(inserted[0].cacheId, null)
    assertEquals(attachCalls.length, 0)
  })

  it('clears a supplied plugin on a No CDM dataset', async () => {
    const { svc, inserted } = buildService()

    await svc.createDataset(datasetDto({ schemaOption: 'no_cdm', plugin: 'omop_cdm_plugin', dataModel: 'omop5-4' }))

    assertEquals(inserted[0].plugin, null)
    assertEquals(inserted[0].dataModel, null)
  })

  it('rolls back the dataset row when post-insert setup fails', async () => {
    const { svc, deleted } = buildService(undefined, new Error('attach failed'))

    await assertRejects(() => svc.createDataset(datasetDto()), Error, 'attach failed')

    assertEquals(deleted, [SOURCE_ID])
  })

  it('persists databaseCode as cache_id for a postgres source dataset', async () => {
    const { svc, inserted } = buildService()

    await svc.createDataset(datasetDto())

    assertEquals(inserted.length, 1)
    assertEquals(inserted[0].cacheId, 'pg_db')
  })

  it('hands trex /attach exactly the cache_id that was persisted (no drift)', async () => {
    const { svc, inserted, attachCalls } = buildService()

    await svc.createDataset(datasetDto())

    assertEquals(attachCalls.length, 1)
    assertEquals(attachCalls[0].cacheIds, [inserted[0].cacheId])
    assertEquals(attachCalls[0].cacheIds, ['pg_db'])
    assertEquals(attachCalls[0].connectionIds, ['pg_db'])
  })

  it('preserves the HANA rule for a hana source dataset', async () => {
    const { svc, inserted, attachCalls } = buildService()

    await svc.createDataset(datasetDto({ dialect: 'hana', databaseCode: 'HANA_DB' }))

    assertEquals(inserted[0].cacheId, 'HANA_DB')
    assertEquals(attachCalls[0].cacheIds, ['HANA_DB'])
  })

  it('honours an explicitly supplied cacheId', async () => {
    const { svc, inserted, attachCalls } = buildService()

    await svc.createDataset(datasetDto({ cacheId: 'explicit_catalog' }))

    assertEquals(inserted[0].cacheId, 'explicit_catalog')
    assertEquals(attachCalls[0].cacheIds, ['explicit_catalog'])
  })
})

describe('createDatasetSnapshot — cache dataset gets its own catalog', () => {
  function snapshotDto() {
    return {
      id: SNAPSHOT_ID,
      sourceDatasetId: SOURCE_ID,
      newDatasetName: 'My Cache',
      schemaName: 'cdm',
      timestamp: new Date(0),
      type: 'omop',
    } as any
  }

  it('does NOT inherit a postgres source row cache_id (which is now the databaseCode)', async () => {
    // Post-fix, the source row's cacheId is its databaseCode. Inheriting it would make the
    // cache build write into the source connection's catalog instead of its own.
    const { svc, inserted } = buildService({
      id: SOURCE_ID,
      tenantId: 'tenant-1',
      databaseCode: 'pg_db',
      cacheId: 'pg_db',
      dialect: 'postgres',
      type: 'source',
      vocabSchemaName: 'vocab',
      resultsSchemaName: 'results',
      tokenDatasetCode: 'tok_1',
      paConfigId: 'pa-1',
      dataModel: 'omop',
      plugin: null,
    })

    await svc.createDatasetSnapshot(snapshotDto())

    assertEquals(inserted.length, 1)
    assertEquals(inserted[0].cacheId, sanitizeIdForCacheId(SNAPSHOT_ID))
    assertEquals(inserted[0].cacheId === 'pg_db', false)
  })

  it('still inherits the source cache_id for HANA (queried directly, no DuckDB cache)', async () => {
    const { svc, inserted } = buildService({
      id: SOURCE_ID,
      tenantId: 'tenant-1',
      databaseCode: 'HANA_DB',
      cacheId: 'HANA_DB',
      dialect: 'hana',
      type: 'source',
      vocabSchemaName: 'VOCAB',
      resultsSchemaName: 'RESULTS',
      tokenDatasetCode: 'tok_1',
      paConfigId: 'pa-1',
      dataModel: 'omop',
      plugin: null,
    })

    await svc.createDatasetSnapshot(snapshotDto())

    assertEquals(inserted[0].cacheId, 'HANA_DB')
  })
})

describe('createDatasetSnapshot — data mart of a webapi dataset', () => {
  const snapshotDto = (type: string) =>
    ({
      id: SNAPSHOT_ID,
      sourceDatasetId: SOURCE_ID,
      newDatasetName: 'My Data Mart',
      schemaName: 'cdm_copy',
      timestamp: new Date(0),
      type,
    }) as any
  const webApiParent = {
    id: SOURCE_ID,
    tenantId: 'tenant-1',
    databaseCode: 'pg_db',
    cacheId: '_parent',
    dialect: 'postgres',
    type: 'webapi',
    vocabSchemaName: 'vocab',
    resultsSchemaName: 'results',
    tokenDatasetCode: 'tok_1',
    paConfigId: 'pa-1',
    dataModel: 'omop',
    plugin: null,
  }

  it('creates the data mart with its own type and cache', async () => {
    const { svc, inserted } = buildService(webApiParent)

    await svc.createDatasetSnapshot(snapshotDto('webapi_datamart'))

    assertEquals(inserted.length, 1)
    assertEquals(inserted[0].type, 'webapi_datamart')
    assertEquals(inserted[0].cacheId, sanitizeIdForCacheId(SNAPSHOT_ID))
  })

  it('stores the picked data exploration configuration', async () => {
    const { svc, inserted } = buildService(webApiParent)
    const picked = '33333333-3333-3333-3333-333333333333'

    await svc.createDatasetSnapshot({ ...snapshotDto('webapi_datamart'), paConfigId: picked })

    assertEquals(inserted[0].paConfigId, picked)
  })

  it("keeps the parent's data exploration configuration when none is picked", async () => {
    const { svc, inserted } = buildService(webApiParent)

    await svc.createDatasetSnapshot(snapshotDto('webapi_datamart'))

    assertEquals(inserted[0].paConfigId, 'pa-1')
  })

  it('refuses a data exploration configuration that is not a UUID', async () => {
    for (const paConfigId of ['', 'pa-2', 5]) {
      const { svc, inserted } = buildService(webApiParent)

      await assertRejects(
        () => svc.createDatasetSnapshot({ ...snapshotDto('webapi_datamart'), paConfigId }),
        BadRequestException,
        'paConfigId must be a UUID',
      )
      assertEquals(inserted.length, 0)
    }
  })

  it('refuses any other type for a copy of a webapi dataset', async () => {
    const { svc, inserted } = buildService(webApiParent)

    await assertRejects(
      () => svc.createDatasetSnapshot(snapshotDto('omop')),
      BadRequestException,
      'must have the type webapi_datamart',
    )
    assertEquals(inserted.length, 0)
  })
})

describe('createDatasetSnapshot — schema option', () => {
  const snapshotDto = () =>
    ({
      id: SNAPSHOT_ID,
      sourceDatasetId: SOURCE_ID,
      newDatasetName: 'My Cache',
      schemaName: 'cdm',
      timestamp: new Date(0),
      type: 'omop',
    }) as any
  const source = (schemaOption?: string) => ({
    id: SOURCE_ID,
    tenantId: 'tenant-1',
    databaseCode: 'pg_db',
    cacheId: 'pg_db',
    dialect: 'postgres',
    type: 'source',
    vocabSchemaName: 'vocab',
    resultsSchemaName: 'results',
    tokenDatasetCode: 'tok_1',
    paConfigId: 'pa-1',
    dataModel: 'omop',
    plugin: null,
    schemaOption,
  })

  it('copies the source schema option, because schema_option is NOT NULL', async () => {
    const { svc, inserted } = buildService(source('create_cdm'))

    await svc.createDatasetSnapshot(snapshotDto())

    assertEquals(inserted[0].schemaOption, 'create_cdm')
  })

  it('falls back to existing_cdm when the source has none', async () => {
    const { svc, inserted } = buildService(source(undefined))

    await svc.createDatasetSnapshot(snapshotDto())

    assertEquals(inserted[0].schemaOption, 'existing_cdm')
  })

  it('refuses to copy a No CDM dataset', async () => {
    const { svc, inserted } = buildService(source('no_cdm'))

    await assertRejects(() => svc.createDatasetSnapshot(snapshotDto()))
    assertEquals(inserted.length, 0)
  })
})

// Danet ignores class-validator on @Body(), so the API enforces these limits in the service.
describe('data source name and summary limits', () => {
  it('trims name and summary', () => {
    assertEquals(normalizeDatasetDetail({ name: '  My source  ', summary: ' Short ' }), {
      name: 'My source',
      summary: 'Short',
    })
  })

  it('accepts exactly 50 / 200 characters after trimming', () => {
    const detail = normalizeDatasetDetail({ name: ` ${'n'.repeat(50)} `, summary: 's'.repeat(200) })
    assertEquals(detail.name.length, 50)
    assertEquals(detail.summary.length, 200)
  })

  it('rejects a name over 50 characters', () => {
    assertThrows(() => normalizeDatasetDetail({ name: 'n'.repeat(51), summary: '' }), Error, '50 characters')
  })

  it('rejects a summary over 200 characters', () => {
    assertThrows(() => normalizeDatasetDetail({ name: 'ok', summary: 's'.repeat(201) }), Error, '200 characters')
  })

  it('createDataset rejects an over-long name before inserting anything', async () => {
    const { svc, inserted } = buildService()

    await assertRejects(() => svc.createDataset(datasetDto({ detail: { name: 'n'.repeat(51) } })))
    assertEquals(inserted.length, 0)
  })
})
