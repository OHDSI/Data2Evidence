import { assertEquals } from '@std/assert'
import { UploadedDcResultsService } from './uploaded-dc-results.service.ts'

const NO_CDM = '1a2b0000-0000-4000-8000-000000000001'
const RESULTS_SCHEMA = '_1a2b0000_0000_4000_8000_000000000001.dc_results'

Deno.test('uploaded results are registered as CDM and Results, never as a default source', async () => {
  // deno-lint-ignore no-explicit-any
  const calls: any[] = []
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, ...args])
    return Promise.resolve()
  }
  const service = new UploadedDcResultsService(
    { getDataset: () => Promise.resolve({ schemaOption: 'no_cdm', tokenDatasetCode: 'tok' }) } as never,
    { getDetail: () => Promise.resolve({ name: 'Registry' }) } as never,
    { getOriginalToken: () => 'Bearer t' } as never,
    { getSources: () => Promise.resolve([]), createSource: record('create') } as never,
    { trexsqlConnection: () => ({ dialect: 'trexdb', connectionString: 'jdbc:trexdb://x', username: '', password: 'p' }) } as never,
    {} as never,
    {} as never,
    { ensureDatasetRole: record('role') } as never,
  )

  await service.register(NO_CDM, 'a.cdm')

  const [create, role] = calls
  assertEquals(create[0], 'create')
  assertEquals(create[1].daimons, [
    { daimonType: 'CDM', tableQualifier: RESULTS_SCHEMA, priority: 0 },
    { daimonType: 'Vocabulary', tableQualifier: 'a.cdm', priority: 0 },
    { daimonType: 'Results', tableQualifier: RESULTS_SCHEMA, priority: 0 },
  ])
  assertEquals(role, ['role', NO_CDM, 'tok'])
})
