/**
 * Run: deno test --allow-env --no-check src/api/LogtoAPI.test.ts
 */
import { assertEquals, assertRejects } from '@std/assert'

Deno.env.set('SERVICE_ROUTES', JSON.stringify({ idIssuerUrl: 'http://logto.test/oidc' }))
Deno.env.set('IDP__BASE_URL', 'http://logto.test')
Deno.env.set('IDP__ALP_ADMIN__CLIENT_ID', 'm2m-client')
Deno.env.set('IDP__ALP_ADMIN__CLIENT_SECRET', 'm2m-secret')
Deno.env.set('IDP__ALP_ADMIN__RESOURCE', 'https://default.logto.app/api')

const { LogtoAPI } = await import('./LogtoAPI.ts')

type Scope = { id: string; name: string }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'total-number': Array.isArray(body) ? String(body.length) : '0'
    }
  })

const fakeLogto = (opts: {
  expiresIn?: number
  resourceScopes?: Scope[]
  roleScopes?: Scope[]
  userRoles?: { id: string; name: string }[]
}) => {
  const calls: string[] = []
  const posted: Record<string, unknown[]> = {}
  const resourceScopes = [...(opts.resourceScopes ?? [])]
  let created = 0

  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    const path = url.pathname
    calls.push(`${method} ${path}`)
    if (method === 'POST') {
      ;(posted[path] ??= []).push(typeof init?.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init?.body)
    }

    if (method === 'POST' && path === '/oidc/token') {
      return json({ access_token: `token-${calls.length}`, expires_in: opts.expiresIn })
    }
    if (method === 'GET' && path === '/api/users') return json([])
    if (method === 'GET' && path === '/api/resources') return json([{ id: 'res-1', indicator: 'x', isDefault: true }])
    if (method === 'GET' && path === '/api/resources/res-1/scopes') return json(resourceScopes)
    if (method === 'POST' && path === '/api/resources/res-1/scopes') {
      const body = posted[path].at(-1) as { name: string }
      const scope = { id: `new-scope-${++created}`, name: body.name }
      resourceScopes.push(scope)
      return json(scope, 201)
    }
    if (method === 'GET' && path === '/api/roles') return json([{ id: 'role-1', name: 'role.researcher.demo' }])
    if (method === 'GET' && path === '/api/roles/role-1/scopes') return json(opts.roleScopes ?? [])
    if (method === 'POST' && path === '/api/roles/role-1/scopes') return json({}, 201)
    if (method === 'GET' && path === '/api/users/user-1/roles') return json(opts.userRoles ?? [])
    if (method === 'POST' && path === '/api/users/user-1/roles') return json({}, 201)
    if (method === 'DELETE' && path === '/api/users/user-1') return new Response(null, { status: 204 })
    if (method === 'DELETE' && path === '/api/users/gone') return json({ message: 'not found' }, 404)
    return json({ message: `unexpected ${method} ${path}` }, 500)
  }) as typeof fetch

  return {
    calls,
    posted,
    count: (entry: string) => calls.filter(c => c === entry).length,
    restore: () => {
      globalThis.fetch = original
    }
  }
}

const RESEARCHER_SCOPES = [
  'role.researcher.demo',
  'role.researcher.ds-1',
  'cohort-reader',
  'cohort-creator',
  'concept-set-creator'
]

const existing = (names: string[]) => names.map(name => ({ id: `scope-${name}`, name }))

Deno.test('the client-credentials token is fetched once and reused while valid', async () => {
  const fake = fakeLogto({ expiresIn: 3600, resourceScopes: existing(RESEARCHER_SCOPES), roleScopes: existing(RESEARCHER_SCOPES) })
  try {
    const api = new LogtoAPI()
    await api.assignRoleToUser('user-1', 'role.researcher.demo', RESEARCHER_SCOPES)
    await api.assignRoleToUser('user-1', 'role.researcher.demo', RESEARCHER_SCOPES)

    assertEquals(fake.count('POST /oidc/token'), 1)
  } finally {
    fake.restore()
  }
})

Deno.test('a token close to expiry is not reused', async () => {
  const fake = fakeLogto({ expiresIn: 30, resourceScopes: existing(['role.x']), roleScopes: [] })
  try {
    const api = new LogtoAPI()
    await api.getUsers()
    await api.getUsers()

    assertEquals(fake.count('POST /oidc/token'), 2)
  } finally {
    fake.restore()
  }
})

Deno.test('a token without expires_in is not cached', async () => {
  const fake = fakeLogto({ expiresIn: undefined })
  try {
    const api = new LogtoAPI()
    await api.getUsers()
    await api.getUsers()

    assertEquals(fake.count('POST /oidc/token'), 2)
  } finally {
    fake.restore()
  }
})

Deno.test('assigning a role lists resource and role scopes once, not once per scope', async () => {
  const fake = fakeLogto({ expiresIn: 3600, resourceScopes: existing(RESEARCHER_SCOPES), roleScopes: existing(RESEARCHER_SCOPES) })
  try {
    await new LogtoAPI().assignRoleToUser('user-1', 'role.researcher.demo', RESEARCHER_SCOPES)

    assertEquals(fake.count('GET /api/resources/res-1/scopes'), 1)
    assertEquals(fake.count('GET /api/roles/role-1/scopes'), 1)
    assertEquals(fake.count('POST /api/roles/role-1/scopes'), 0)
    assertEquals(fake.count('POST /api/resources/res-1/scopes'), 0)
  } finally {
    fake.restore()
  }
})

Deno.test('missing scopes are created and attached to the role in one call', async () => {
  const fake = fakeLogto({
    expiresIn: 3600,
    resourceScopes: existing(['role.researcher.demo', 'cohort-reader']),
    roleScopes: existing(['role.researcher.demo'])
  })
  try {
    await new LogtoAPI().assignRoleToUser('user-1', 'role.researcher.demo', RESEARCHER_SCOPES)

    assertEquals(
      (fake.posted['/api/resources/res-1/scopes'] as { name: string }[]).map(s => s.name),
      ['role.researcher.ds-1', 'cohort-creator', 'concept-set-creator']
    )
    assertEquals(fake.posted['/api/roles/role-1/scopes'], [
      { scopeIds: ['new-scope-1', 'scope-cohort-reader', 'new-scope-2', 'new-scope-3'] }
    ])
  } finally {
    fake.restore()
  }
})

Deno.test('the role is still assigned to a user who does not hold it', async () => {
  const fake = fakeLogto({ expiresIn: 3600, resourceScopes: existing(RESEARCHER_SCOPES), roleScopes: existing(RESEARCHER_SCOPES) })
  try {
    await new LogtoAPI().assignRoleToUser('user-1', 'role.researcher.demo', RESEARCHER_SCOPES)

    assertEquals(fake.posted['/api/users/user-1/roles'], [{ roleIds: ['role-1'] }])
  } finally {
    fake.restore()
  }
})

Deno.test('ensureDatasetRole attaches every researcher scope in one call', async () => {
  const fake = fakeLogto({ expiresIn: 3600, resourceScopes: [], roleScopes: [] })
  try {
    await new LogtoAPI().ensureDatasetRole('ds-1', 'demo')

    assertEquals(fake.count('GET /api/resources/res-1/scopes'), 1)
    assertEquals(fake.count('POST /api/roles/role-1/scopes'), 1)
    assertEquals((fake.posted['/api/roles/role-1/scopes'][0] as { scopeIds: string[] }).scopeIds.length, 6)
  } finally {
    fake.restore()
  }
})

Deno.test('deleting a Logto user that is already gone succeeds', async () => {
  const fake = fakeLogto({})
  try {
    const api = new LogtoAPI()
    await api.deleteUser('user-1')
    await api.deleteUser('gone')
    assertEquals(fake.count('DELETE /api/users/gone'), 1)
  } finally {
    fake.restore()
  }
})

Deno.test('deleting a Logto user still fails on other errors', async () => {
  const fake = fakeLogto({})
  try {
    await assertRejects(() => new LogtoAPI().deleteUser('broken'))
  } finally {
    fake.restore()
  }
})
