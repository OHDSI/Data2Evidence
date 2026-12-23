import { describe, expect, it } from 'vitest'
import { tokenEmail, tokenSubject } from './jwt'

const token = (claims: object) => {
  const bytes = new TextEncoder().encode(JSON.stringify(claims))
  return `h.${btoa(String.fromCharCode(...bytes)).replace(/=+$/, '')}.s`
}

describe('tokenEmail', () => {
  it('reads the email claim', () => {
    expect(tokenEmail(token({ email: 'a@b.c', sub: 'x' }))).toBe('a@b.c')
  })

  it('reads non-ASCII characters as UTF-8', () => {
    expect(tokenEmail(token({ email: 'jürgen.müller@b.c' }))).toBe('jürgen.müller@b.c')
  })

  it('returns nothing without a usable claim or token', () => {
    expect(tokenEmail(token({ sub: 'x' }))).toBeUndefined()
    expect(tokenEmail(token({ email: '' }))).toBeUndefined()
    expect(tokenEmail('not-a-jwt')).toBeUndefined()
    expect(tokenEmail(null)).toBeUndefined()
  })
})

describe('tokenSubject', () => {
  it('reads the sub claim', () => {
    expect(tokenSubject(token({ sub: 'idp-1' }))).toBe('idp-1')
    expect(tokenSubject(token({ email: 'a@b.c' }))).toBeUndefined()
  })
})
