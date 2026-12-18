import { describe, expect, it } from 'vitest'
import { parseAccountRoute, sectionHash } from './routes'

describe('parseAccountRoute', () => {
  it('reads the account sections', () => {
    expect(parseAccountRoute('#/plugins/account/details')).toEqual({ kind: 'section', section: 'details' })
    expect(parseAccountRoute('#/plugins/account/terms-of-use')).toEqual({ kind: 'section', section: 'terms-of-use' })
    expect(parseAccountRoute('#/plugins/account/imprint?x=1')).toEqual({ kind: 'section', section: 'imprint' })
  })

  it('reads the sign out route', () => {
    expect(parseAccountRoute('#/plugins/account/sign-out')).toEqual({ kind: 'signOut' })
  })

  it('falls back to account details for anything else', () => {
    for (const hash of ['', '#/plugins/account/', '#/plugins/account/unknown', '#/plugins/account/go/admin', '#/cohorts']) {
      expect(parseAccountRoute(hash)).toEqual({ kind: 'section', section: 'details' })
    }
  })

  it('builds the hash for a section', () => {
    expect(sectionHash('privacy-policy')).toBe('#/plugins/account/privacy-policy')
  })
})
