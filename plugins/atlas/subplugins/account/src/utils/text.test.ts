import { describe, expect, it } from 'vitest'
import { TEXT, messagesFor, setLocale } from './text'

describe('text', () => {
  it('falls back to English for a locale without messages', () => {
    expect(messagesFor('de').myAccount).toBe('My account')
    expect(messagesFor('en-GB').myAccount).toBe('My account')
    expect(messagesFor(undefined).myAccount).toBe('My account')
  })

  it('keeps TEXT on English after a locale switch', () => {
    setLocale('zh')
    expect(TEXT.accountDetails).toBe('Account details')
    expect(TEXT.passwordDialog.rules.length(8)).toBe('At least 8 characters')
  })
})
