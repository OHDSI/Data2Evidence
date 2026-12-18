import { LOGOUT_URL } from './routes'

const ID_TOKEN_KEY = 'atlas_id_token'
const OIDC_CFG_KEY = 'atlas_oidc_cfg'

// Trex only returns to registered URLs, and the portal's is the portal root.
const POST_LOGOUT_PATH = '/d2e/portal'

// The portal logout alone cannot end a session that began at Atlas's sign-in,
// so end it at trex, with the id token the sign-in bridge kept.
export function signOutUrl(origin: string, storage: Pick<Storage, 'getItem'> = localStorage): string {
  const idToken = storage.getItem(ID_TOKEN_KEY)
  let cfg: { endSessionEndpoint?: string; clientId?: string } = {}
  try {
    cfg = JSON.parse(storage.getItem(OIDC_CFG_KEY) || '{}')
  } catch {
    cfg = {}
  }
  if (!idToken || !cfg.endSessionEndpoint) return LOGOUT_URL
  const url = new URL(cfg.endSessionEndpoint, origin)
  url.searchParams.set('id_token_hint', idToken)
  if (cfg.clientId) url.searchParams.set('client_id', cfg.clientId)
  url.searchParams.set('post_logout_redirect_uri', `${origin}${POST_LOGOUT_PATH}`)
  return url.toString()
}

// What the portal logout clears, for when trex returns past it.
export function clearBrowserSession(): void {
  localStorage.clear()
  sessionStorage.clear()
  const host = window.location.hostname
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim()
    if (!name) continue
    for (const path of ['/', '/d2e', '/atlas', '/WebAPI']) {
      for (const domain of ['', host, `.${host}`]) {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}${domain ? `; domain=${domain}` : ''}`
      }
    }
  }
}
