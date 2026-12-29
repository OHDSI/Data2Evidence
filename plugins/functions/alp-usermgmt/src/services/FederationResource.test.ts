import { assertEquals, assertRejects } from '@std/assert'
import { env } from '../env'
import { workforceGroups } from './FederationResource'
import { directDatasetAccess } from './EntitlementsSyncService'

Deno.test('workforce pages and PhysioNet decisions use only the linked identity', async () => {
  const previous = { ...env }
  const original = globalThis.fetch
  const endpoint = 'https://graph.microsoft.com/v1.0/me/memberOf'
  const group = { id: 'one', '@odata.type': '#microsoft.graph.group' }
  const page = { value: [group, { id: 'other', '@odata.type': '#microsoft.graph.directoryRole' }],
    '@odata.nextLink': endpoint + '?$skiptoken=a%2Bb' }
  try {
    env.TREX_FEDERATION_ADMIN_URL = 'https://trex.test/admin/federation'
    env.TREX_SERVICE_ROLE_KEY = 'key'
    const requests: unknown[] = []
    let responses: Response[] = []
    globalThis.fetch = async (url, init) => {
      assertEquals(url, env.TREX_FEDERATION_ADMIN_URL + '/resource')
      assertEquals(new Headers(init?.headers).get('Authorization'), 'Bearer key')
      assertEquals(init?.redirect, 'error')
      requests.push(JSON.parse(String(init?.body)))
      return responses.shift()!
    }
    const ok = (data: unknown) => Response.json({ status: 200, data })
    responses = [ok(page), ok({ value: [group, { ...group, id: 'two' }] })]
    assertEquals(await workforceGroups('person'), ['one', 'two'])
    assertEquals(requests, ['$select=id&$top=999', '$skiptoken=a%2Bb'].map(query =>
      ({ userId: 'person', providerId: 'entra', query })))
    for (const bad of [ok(page), ok({ value: [{}] }), ok({ ...page, '@odata.nextLink': 'https://other.test/' }),
      new Response(null, { status: 503 })]) {
      responses = [ok(page), bad]
      await assertRejects(() => workforceGroups('person'))
    }
    const access = () => directDatasetAccess('person', { slug: 'demo', version: '1.0' })
    responses = [ok({ has_access: true }), ok({ has_access: false }), Response.json({ status: 404 }),
      new Response(null, { status: 404 }), ok({ has_access: 'false' })]
    assertEquals(await access(), true)
    assertEquals(requests.at(-1), { providerId: 'physionet', userId: 'person', query: 'slug=demo&version=1.0' })
    assertEquals(await access(), false)
    assertEquals(await access(), false)
    await assertRejects(access)
    await assertRejects(access)
  } finally {
    globalThis.fetch = original
    Object.assign(env, previous)
  }
})
