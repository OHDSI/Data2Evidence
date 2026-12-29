import { env } from '../env'

export async function federationResource(providerId: string, userId: string, query: string, signal = AbortSignal.timeout(10000)) {
  const url = env.TREX_FEDERATION_ADMIN_URL
  const key = env.TREX_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing federation service configuration')
  const response = await fetch(url + '/resource', {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId, userId, query })
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Federation resource unavailable')
  }
  const result = await response.json()
  if (result?.status !== 200 && result?.status !== 404) throw new Error('Invalid federation response')
  return result as { status: number; data: unknown }
}

// Reconcile only after a complete snapshot. Missing or broken pages must
// never turn an upstream outage into removal of mapped roles.
export async function workforceGroups(userId: string): Promise<string[]> {
  const endpoint = 'https://graph.microsoft.com/v1.0/me/memberOf'
  const signal = AbortSignal.timeout(20000)
  const seen = new Set<string>()
  const groups = new Set<string>()
  let next = endpoint + '?$select=id&$top=999'
  for (;;) {
    if (typeof next !== 'string' || !next.startsWith(endpoint + '?') || next.includes('#') ||
        seen.has(next) || seen.size >= 100) throw new Error('Invalid Graph continuation')
    seen.add(next)
    const result = await federationResource('entra', userId, next.slice(endpoint.length + 1), signal)
    const page = result.data as Record<string, unknown>
    if (result.status !== 200 || !Array.isArray(page?.value)) throw new Error('Invalid Graph page')
    for (const item of page.value) {
      if (typeof item?.['@odata.type'] !== 'string' || !item['@odata.type'] ||
          typeof item.id !== 'string' || !item.id) throw new Error('Invalid Graph membership')
      if (item['@odata.type'] === '#microsoft.graph.group') groups.add(item.id)
    }
    if (page['@odata.nextLink'] == null) return [...groups]
    next = page['@odata.nextLink'] as string
  }
}
