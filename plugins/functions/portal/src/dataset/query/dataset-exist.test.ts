import { describe, it } from '@std/testing/bdd'
import { assertEquals, assertRejects } from '@std/assert'
import { HttpException } from '@danet/core'
import { DatasetQueryService } from './dataset-query.service.ts'

function createService(found: unknown = null) {
  const calls: unknown[] = []
  const datasetRepo = {
    findOne: (options: unknown) => {
      calls.push(options)
      return Promise.resolve(found)
    },
  }
  const requestContext = { getAuthToken: () => ({ sub: 'user-1' }) }
  const service = new DatasetQueryService(
    {} as any,
    datasetRepo as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    requestContext as any,
  )
  return { service, calls }
}

describe('DatasetQueryService.hasDataset', () => {
  for (const params of [{}, { databaseName: 'x' }, { tokenDatasetCode: '' }]) {
    it(`returns 400 for ${JSON.stringify(params)}`, async () => {
      const { service, calls } = createService()
      const err = await assertRejects(() => service.hasDataset(params as any), HttpException)
      assertEquals((err as HttpException).status, 400)
      assertEquals(calls.length, 0)
    })
  }

  it('filters by tokenDatasetCode only, ignoring unknown params', async () => {
    const { service, calls } = createService({ id: 'd1' })
    const result = await service.hasDataset({ tokenDatasetCode: 'abc', databaseName: 'x' } as any)
    assertEquals(result, { id: 'd1' })
    assertEquals(calls, [{ where: { tokenDatasetCode: 'abc' } }])
  })

  it('filters by databaseCode', async () => {
    const { service, calls } = createService(null)
    assertEquals(await service.hasDataset({ databaseCode: 'db1' }), null)
    assertEquals(calls, [{ where: { databaseCode: 'db1' } }])
  })
})
