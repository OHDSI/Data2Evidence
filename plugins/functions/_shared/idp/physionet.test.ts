import { assertEquals, assertRejects } from '@std/assert'
import { configurePhysioNet } from './physionet.ts'
import type { ProviderBody } from './migration/federation-admin.ts'

Deno.test('direct PhysioNet registration is opt-in and separate from Entra and Logto', async () => {
  const config = { issuer: 'https://physionet.org', clientId: 'id', clientSecret: 'secret', autoProvision: true }
  const registrations: ProviderBody[] = []
  const disabled: string[] = []
  const admin = {
    async upsertProvider(id: string, body: ProviderBody) {
      assertEquals(id, 'physionet')
      registrations.push(body)
    },
    async setProviderEnabled(id: string) { disabled.push(id); return 'ok' as const }
  }
  await configurePhysioNet('trex', { ...config, issuer: '' }, false, admin)
  assertEquals(disabled, [])
  await configurePhysioNet('trex', config, false, admin)
  assertEquals(disabled, ['entra', 'entra_external'])
  assertEquals(registrations[0], { ...config, displayName: 'PhysioNet', enabled: true,
    groupsSource: 'none', scopes: 'openid profile email credentialing:read',
    authorizationEndpoint: 'https://physionet.org/oauth/authorize/' })
  await configurePhysioNet('logto-federated', config, false, admin)
  assertEquals(disabled.at(-1), 'physionet')
  for (const issuer of ['http://insecure.test', 'https://user@host.test', 'https://host.test/path']) {
    await assertRejects(() => configurePhysioNet('trex', { ...config, issuer }, false, admin))
    assertEquals(disabled.at(-1), 'physionet')
  }
  assertEquals(registrations.length, 1)
})
