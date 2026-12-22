import { describe, expect, it } from 'vitest'
import { signOutUrl } from './signOut'

const ORIGIN = 'https://d2e.example'

function storage(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null }
}

describe('signOutUrl', () => {
  it('ends the trex session with the stored id token', () => {
    const url = new URL(
      signOutUrl(
        ORIGIN,
        storage({
          atlas_id_token: 'idt',
          atlas_oidc_cfg: JSON.stringify({ endSessionEndpoint: `${ORIGIN}/trex/oidc/oauth2/end-session`, clientId: 'd2e-webapi' }),
        }),
      ),
    )
    expect(url.origin + url.pathname).toBe(`${ORIGIN}/trex/oidc/oauth2/end-session`)
    expect(url.searchParams.get('id_token_hint')).toBe('idt')
    expect(url.searchParams.get('client_id')).toBe('d2e-webapi')
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(`${ORIGIN}/d2e/portal`)
  })

  it('falls back to the portal logout without an id token or end-session endpoint', () => {
    expect(signOutUrl(ORIGIN, storage({}))).toBe('/d2e/portal/logout')
    expect(signOutUrl(ORIGIN, storage({ atlas_id_token: 'idt', atlas_oidc_cfg: '{}' }))).toBe('/d2e/portal/logout')
    expect(signOutUrl(ORIGIN, storage({ atlas_id_token: 'idt', atlas_oidc_cfg: 'not json' }))).toBe('/d2e/portal/logout')
  })
})
