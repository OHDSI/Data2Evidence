import { describe, it } from '@std/testing/bdd'
import { assertEquals, assertRejects } from '@std/assert'
import { NoCdmResultsService } from './no-cdm-results.service.ts'
import { findSharedVocabularies } from '../webapi/no-cdm-source.ts'

const NO_CDM = '1a2b0000-0000-4000-8000-000000000001'
const NO_CDM_CACHE = '_1a2b0000_0000_4000_8000_000000000001'

const source = (key: string, dialect: string, daimons: Record<string, [string, number]>) => ({
  sourceId: 7,
  sourceKey: key,
  sourceName: key,
  sourceDialect: dialect,
  sourceConnection: '',
  daimons: Object.entries(daimons).map(([daimonType, [tableQualifier, priority]]) => ({
    sourceDaimonId: 1, daimonType, tableQualifier, priority,
  })),
})
const direct = (key: string, priority: number) =>
  source(key, 'postgresql', { CDM: ['cdm', priority], Vocabulary: ['vocab', priority], Results: ['res', 1] })
const noCdm = (vocabulary: string) =>
  source(NO_CDM, 'trexdb', {
    CDM: [`${NO_CDM_CACHE}.dc_results`, 0],
    Vocabulary: [vocabulary, 0],
    Results: [`${NO_CDM_CACHE}.dc_results`, 0],
  })

function setup(sources: unknown[], dataset: unknown = { schemaOption: 'no_cdm', tokenDatasetCode: 'tok' }) {
  // deno-lint-ignore no-explicit-any
  const calls: any[] = []
  const record = (name: string, result?: unknown) => (...args: unknown[]) => {
    calls.push([name, ...args])
    return Promise.resolve(result)
  }
  const service = new NoCdmResultsService(
    { getDataset: () => Promise.resolve(dataset) } as never,
    { getDetail: () => Promise.resolve({ name: 'Registry' }) } as never,
    { getOriginalToken: () => 'Bearer t' } as never,
    {
      getSources: () => Promise.resolve(sources),
      createSource: record('create'),
      updateSource: record('update'),
      deleteCacheFile: record('deleteCache'),
    } as never,
    {
      deleteSourceForDataset: record('deleteSource'),
      trexsqlConnection: () => ({ dialect: 'trexdb', connectionString: 'jdbc:trexdb://x', username: '', password: 'p' }),
    } as never,
    { rebuildDcVocabulary: record('rebuild') } as never,
    { createCache: record('createCache') } as never,
    { ensureDatasetRole: record('role') } as never,
  )
  return { service, calls }
}

describe('shared vocabulary', () => {
  it('is the highest priority, the first on a tie, and never a No CDM dataset', () => {
    assertEquals(
      findSharedVocabularies([noCdm('x.y'), direct('a', 0), direct('b', 1), direct('c', 1)]),
      ['b.cdm', 'c.cdm', 'a.cdm'],
    )
    assertEquals(findSharedVocabularies([noCdm('x.y')]), [])
  })

  it('is read live from HANA, which has no cached copy', () => {
    const hana = source('h', 'trexdb', { CDM: ['H__srcdb.CDM', 0], Vocabulary: ['H__srcdb.VOCAB', 0] })
    assertEquals(findSharedVocabularies([hana]), ['H__srcdb.VOCAB'])
  })
})

describe('NoCdmResultsService', () => {
  it('creates nothing without a shared vocabulary or for a dataset with a CDM', async () => {
    const none = setup([])
    await assertRejects(() => none.service.prepare(NO_CDM), Error, 'No shared vocabulary')
    const cdm = setup([direct('a', 1)], { schemaOption: 'existing_cdm' })
    await assertRejects(() => cdm.service.prepare(NO_CDM), Error, 'has a CDM')
    assertEquals([...none.calls, ...cdm.calls], [])
  })

  it('registers the results schema as CDM and Results, never as a default', async () => {
    const { service, calls } = setup([direct('a', 1)])
    await service.register(NO_CDM, 'a.cdm')
    const [create, role] = calls
    assertEquals(create[0], 'create')
    assertEquals(create[1].daimons, [
      { daimonType: 'CDM', tableQualifier: `${NO_CDM_CACHE}.dc_results`, priority: 0 },
      { daimonType: 'Vocabulary', tableQualifier: 'a.cdm', priority: 0 },
      { daimonType: 'Results', tableQualifier: `${NO_CDM_CACHE}.dc_results`, priority: 0 },
    ])
    assertEquals(role, ['role', NO_CDM, 'tok'])
  })

  it('rebuilds only datasets whose vocabulary is gone, and only if another exists', async () => {
    const moved = setup([noCdm('gone.cdm'), direct('a', 1)])
    await moved.service.replaceMissingVocabulary()
    assertEquals(moved.calls, [['rebuild', NO_CDM, 'Bearer t']])
    const fine = setup([noCdm('a.cdm'), direct('a', 1)])
    await fine.service.replaceMissingVocabulary()
    const none = setup([noCdm('gone.cdm')])
    await none.service.replaceMissingVocabulary()
    assertEquals([...fine.calls, ...none.calls], [])
  })
})
