import { describe, it, beforeEach, afterEach } from '@std/testing/bdd'
import { assertEquals, assertRejects } from '@std/assert'

Deno.env.set('SERVICE_ROUTES', JSON.stringify({ analytics: 'http://analytics.local' }))

const { AnalyticsApi } = await import('./analytics.api.ts')

const requestContext = { getOriginalToken: () => '' }
const datasetsWithSchema = [{ databaseCode: 'db', cacheId: null, schemaName: 'cdm' }]
const filterParams = { age: { gte: 18, lte: 65 } }

describe('AnalyticsApi', () => {
  let originalTrex: unknown
  let send: (method: string, url: string, body?: unknown) => Promise<unknown>

  beforeEach(() => {
    originalTrex = (globalThis as any).Trex
    ;(globalThis as any).Trex = {
      tokioChannel: () => ({
        get: (url: string) => send('GET', url),
        post: (url: string, body: unknown) => send('POST', url, body)
      })
    }
  })

  afterEach(() => {
    ;(globalThis as any).Trex = originalTrex
  })

  it('posts dataset filter parameters in the request body', async () => {
    const calls: unknown[] = []
    send = (method, url, body) => {
      calls.push({ method, url, body })
      return Promise.resolve({ data: { cdm: 'ok' } })
    }
    const api = new AnalyticsApi(requestContext as any)
    assertEquals(await api.getDatabaseSchemaFilter(datasetsWithSchema, filterParams as any), { cdm: 'ok' })
    assertEquals(calls, [
      {
        method: 'POST',
        url: 'http://analytics.local/analytics-svc/api/services/dataset-filter/database-schema-filter',
        body: { datasetsWithSchema, filterParams }
      }
    ])
  })

  it('posts filter scope datasets in the request body', async () => {
    const calls: unknown[] = []
    send = (method, url, body) => {
      calls.push({ method, url, body })
      return Promise.resolve({ data: { scopes: [] } })
    }
    const api = new AnalyticsApi(requestContext as any)
    assertEquals(await api.getFilterScopes(datasetsWithSchema), { scopes: [] })
    assertEquals(calls, [
      {
        method: 'POST',
        url: 'http://analytics.local/analytics-svc/api/services/dataset-filter/filter-scopes',
        body: { datasetsWithSchema }
      }
    ])
  })

  for (const [name, call] of [
    ['getDatabaseSchemaFilter', (api: any) => api.getDatabaseSchemaFilter(datasetsWithSchema, filterParams)],
    ['getFilterScopes', (api: any) => api.getFilterScopes(datasetsWithSchema)]
  ] as const) {
    it(`${name} rethrows failures as a plain error with a generic message`, async () => {
      const upstream = Object.assign(new Error('uri too long'), {
        isAxiosError: true,
        config: { url: 'http://analytics.local/x' },
        response: { status: 414 }
      })
      send = () => Promise.reject(upstream)
      const api = new AnalyticsApi(requestContext as any)
      const error = await assertRejects(() => call(api))
      assertEquals(Object.keys(error as object), [])
      assertEquals((error as Error).message.startsWith('Failed to get dataset filter'), true)
    })
  }
})
