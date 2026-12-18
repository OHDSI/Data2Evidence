import { describe, expect, it } from 'vitest'
import { generatePassword, meetsAllRules, meetsRule, SPECIAL_CHARACTERS } from './password'

describe('password rules', () => {
  it('needs at least 8 characters', () => {
    expect(meetsRule('1234567', 'length')).toBe(false)
    expect(meetsRule('12345678', 'length')).toBe(true)
  })

  it('needs a letter, a number and one of ! @ # $ % & *', () => {
    expect(meetsRule('12345678', 'letter')).toBe(false)
    expect(meetsRule('a', 'letter')).toBe(true)
    expect(meetsRule('abc', 'number')).toBe(false)
    expect(meetsRule('a1', 'number')).toBe(true)
    expect(meetsRule('a1^_-', 'special')).toBe(false)
    expect(meetsRule('a1&', 'special')).toBe(true)
  })

  it('accepts a password only when every rule is met', () => {
    expect(meetsAllRules('abcdefg1')).toBe(false)
    expect(meetsAllRules('abcdefg1!')).toBe(true)
  })

  it('generates 12 character passwords that meet every rule', () => {
    for (let i = 0; i < 200; i++) {
      const password = generatePassword()
      expect(password).toHaveLength(12)
      expect(password).toMatch(/^[A-Za-z0-9!@#$%&*]+$/)
      expect(meetsAllRules(password)).toBe(true)
    }
  })

  it('can pick every character', () => {
    const seen = new Set(Array.from({ length: 500 }, () => generatePassword()).join(''))
    for (const char of 'AZaz09' + SPECIAL_CHARACTERS) expect(seen.has(char)).toBe(true)
  })
})
