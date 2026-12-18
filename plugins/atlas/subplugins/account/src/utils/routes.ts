export const PLUGIN_ID = 'account'

export const DETAILS = 'details'
export const LEGAL_SECTIONS = ['terms-of-use', 'privacy-policy', 'imprint'] as const

export type LegalSection = (typeof LEGAL_SECTIONS)[number]
export type AccountSection = typeof DETAILS | LegalSection
export type PortalTarget = 'atlas' | 'admin' | 'etl'

export type AccountRoute =
  | { kind: 'section'; section: AccountSection }
  | { kind: 'signOut' }

export const SIGN_OUT = 'sign-out'

export function parseAccountRoute(hash: string): AccountRoute {
  const path = hash.replace(/^#/, '').split('?')[0]
  const segments = path.split('/').filter(Boolean)
  if (segments[0] !== 'plugins' || segments[1] !== PLUGIN_ID) return { kind: 'section', section: DETAILS }
  const [first] = segments.slice(2)
  if (first === SIGN_OUT) return { kind: 'signOut' }
  if ((LEGAL_SECTIONS as readonly string[]).includes(first)) return { kind: 'section', section: first as LegalSection }
  return { kind: 'section', section: DETAILS }
}

export function sectionHash(section: AccountSection): string {
  return `#/plugins/${PLUGIN_ID}/${section}`
}

export const PORTAL_URLS: Record<PortalTarget, string> = {
  atlas: '/atlas/',
  admin: '/d2e/portal/systemadmin',
  etl: '/d2e/portal/etl',
}

export const LOGOUT_URL = '/d2e/portal/logout'
