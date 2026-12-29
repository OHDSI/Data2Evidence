import { assertEquals, assertRejects } from '@std/assert'
import { configureEntra } from './entra.ts'
import type { ProviderBody } from './migration/federation-admin.ts'

const config = {
  tenantId: 'aaaaaaaa-1234-1234-1234-123456789abc',
  clientId: 'bbbbbbbb-1234-1234-1234-123456789abc',
  clientSecret: 'test-only',
  groupsClaim: 'groups',
  autoProvision: true
}

function recorder() {
  const registrations: [string, ProviderBody][] = []
  const disabled: [string, boolean][] = []
  return {
    registrations, disabled,
    async upsertProvider(id: string, body: ProviderBody) { registrations.push([id, body]) },
    async setProviderEnabled(id: string, enabled: boolean) {
      disabled.push([id, enabled])
      return 'ok' as const
    }
  }
}

Deno.test('direct Entra registers the tenant v2 issuer and refreshes the same provider on restart', async () => {
  const admin = recorder()
  await configureEntra('trex', config, admin)
  const authority = 'https://login.microsoftonline.com/' + config.tenantId
  assertEquals(admin.registrations, [['entra', {
    displayName: 'Microsoft Entra ID',
    clientId: config.clientId, clientSecret: config.clientSecret,
    issuer: authority + '/v2.0', authorizationEndpoint: authority + '/oauth2/v2.0/authorize',
    scopes: 'openid profile', groupsSource: 'claim', groupsClaim: 'groups',
    autoProvision: true, enabled: true
  }]])
  await configureEntra('trex', { ...config, groupsClaim: 'roles', clientSecret: 'rotated', autoProvision: false }, admin)
  const [id, provider] = admin.registrations[1]
  assertEquals([id, provider.groupsClaim, provider.clientSecret, provider.autoProvision], ['entra', 'roles', 'rotated', false])
  assertEquals(admin.disabled, [['entra_external', false], ['entra_external', false]])
})

Deno.test('native boot makes no request and Logto mode disables a stale direct provider', async () => {
  const admin = recorder()
  await configureEntra('trex', { ...config, tenantId: '' }, admin)
  assertEquals(admin.disabled, [])
  await configureEntra('logto-federated', config, admin)
  assertEquals(admin.disabled, [['entra_external', false], ['entra', false]])
  assertEquals(admin.registrations, [])
})

Deno.test('invalid direct configuration disables stale registration without sending credentials', async () => {
  for (const invalid of [{ tenantId: 'common' }, { tenantId: 'organizations' }, { clientId: '' },
    { clientSecret: ' ' }, { groupsClaim: 'preferred_username' }]) {
    const admin = recorder()
    await assertRejects(() => configureEntra('trex', { ...config, ...invalid }, admin))
    assertEquals(admin.registrations, [])
    assertEquals(admin.disabled, [['entra_external', false], ['entra', false]])
  }
})

Deno.test('External ID uses CIAM discovery, a tenant-bound issuer and no group claim', async () => {
  const admin = recorder()
  await configureEntra('trex', { ...config, tenantSubdomain: 'Customers', groupsClaim: 'roles' }, admin)
  const authority = 'https://customers.ciamlogin.com/' + config.tenantId
  assertEquals(admin.disabled, [['entra', false]])
  assertEquals(admin.registrations, [['entra_external', {
    displayName: 'Microsoft Entra External ID',
    clientId: config.clientId, clientSecret: config.clientSecret,
    issuer: `https://${config.tenantId}.ciamlogin.com/${config.tenantId}/v2.0`,
    discoveryUrl: authority + '/v2.0/.well-known/openid-configuration',
    authorizationEndpoint: authority + '/oauth2/v2.0/authorize',
    scopes: 'openid profile', groupsSource: 'none', autoProvision: true, enabled: true
  }]])
})

Deno.test('External ID rejects a URL or malformed subdomain before sending credentials', async () => {
  for (const tenantSubdomain of ['https://example.org', 'x.com', 'x/path', '-example', 'x,other']) {
    const admin = recorder()
    await assertRejects(() => configureEntra('trex', { ...config, tenantSubdomain }, admin))
    assertEquals(admin.registrations, [])
    assertEquals(admin.disabled, [['entra', false], ['entra_external', false]])
  }
})
