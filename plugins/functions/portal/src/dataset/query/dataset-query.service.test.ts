import { describe, it } from '@std/testing/bdd'
import { assertEquals, assertRejects } from '@std/assert'
import { HttpException } from '@danet/core'
import { DatasetQueryService } from './dataset-query.service.ts'

function createService(release: unknown = null) {
  const params: unknown[] = []
  const queryBuilder = {
    where: (_sql: string, p: unknown) => {
      params.push(p)
      return queryBuilder
    },
    getOne: () => Promise.resolve(release),
    getMany: () => Promise.resolve(release ? [release] : []),
  }
  const releaseRepo = { createQueryBuilder: () => queryBuilder }
  const requestContext = { getAuthToken: () => ({ sub: 'user-1' }) }
  const service = new DatasetQueryService(
    {} as any,
    {} as any,
    releaseRepo as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    requestContext as any,
  )
  return { service, params }
}

async function expectStatus(fn: () => Promise<unknown>, status: number) {
  const err = await assertRejects(fn, HttpException)
  assertEquals((err as HttpException).status, status)
}

describe('DatasetQueryService.getDatasetReleaseById', () => {
  for (const id of ['b6b0c3d2-2f7e-4a43-9a51-9f2a4f6c1e11', 'abc', '1.5', '-1', '', '99999999999']) {
    it(`returns 400 for id "${id}"`, async () => {
      const { service, params } = createService()
      await expectStatus(() => service.getDatasetReleaseById(id), 400)
      assertEquals(params.length, 0)
    })
  }

  it('returns 404 when the release does not exist', async () => {
    const { service, params } = createService(null)
    await expectStatus(() => service.getDatasetReleaseById('42'), 404)
    assertEquals(params, [{ id: 42 }])
  })

  it('returns the release for a numeric id', async () => {
    const releaseDate = new Date('2024-01-02')
    const { service } = createService({ id: 7, name: 'r1', datasetId: 'd1', releaseDate })
    assertEquals(await service.getDatasetReleaseById('7'), {
      id: 7,
      name: 'r1',
      datasetId: 'd1',
      releaseDate,
    })
  })
})

describe('DatasetQueryService.getDatasetReleases', () => {
  for (const datasetId of ['bad', '', undefined]) {
    it(`returns 400 for datasetId ${JSON.stringify(datasetId)}`, async () => {
      const { service, params } = createService()
      await expectStatus(() => service.getDatasetReleases(datasetId as string), 400)
      assertEquals(params.length, 0)
    })
  }

  it('lists releases for a valid datasetId', async () => {
    const datasetId = 'b6b0c3d2-2f7e-4a43-9a51-9f2a4f6c1e11'
    const { service, params } = createService({ id: 1, name: 'r1', releaseDate: '2024-01-02T10:00:00Z' })
    assertEquals(await service.getDatasetReleases(datasetId), [
      { id: 1, name: 'r1', releaseDate: '2024-01-02' },
    ])
    assertEquals(params, [{ datasetId }])
  })
})
