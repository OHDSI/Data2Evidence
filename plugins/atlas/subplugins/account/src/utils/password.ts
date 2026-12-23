export const MIN_PASSWORD_LENGTH = 8

export const SPECIAL_CHARACTERS = '!@#$%&*'

export type PasswordRule = 'length' | 'letter' | 'number' | 'special'

const RULES: Record<PasswordRule, (password: string) => boolean> = {
  length: password => password.length >= MIN_PASSWORD_LENGTH,
  letter: password => /[A-Za-z]/.test(password),
  number: password => /\d/.test(password),
  special: password => [...password].some(char => SPECIAL_CHARACTERS.includes(char)),
}

export const PASSWORD_RULES = Object.keys(RULES) as PasswordRule[]

export const meetsRule = (password: string, rule: PasswordRule): boolean => RULES[rule](password)

export const meetsAllRules = (password: string): boolean => PASSWORD_RULES.every(rule => meetsRule(password, rule))

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const DIGITS = '0123456789'

// Rejection sampling, so every index is equally likely.
function randomIndex(max: number): number {
  const mask = 2 ** Math.ceil(Math.log2(max)) - 1
  const buffer = new Uint32Array(1)
  for (;;) {
    const value = crypto.getRandomValues(buffer)[0] & mask
    if (value < max) return value
  }
}

const pick = (chars: string): string => chars[randomIndex(chars.length)]

// One of each required kind, the rest from all of them, then shuffled.
export function generatePassword(length = 12): string {
  const all = LETTERS + DIGITS + SPECIAL_CHARACTERS
  const chars = [pick(LETTERS), pick(DIGITS), pick(SPECIAL_CHARACTERS)]
  while (chars.length < length) chars.push(pick(all))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}
