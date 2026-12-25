import { describe, it, expect } from 'vitest'
import JSONUtils from '../JSONUtils'

describe('JSONUtils.createPathInObject', () => {
  it('creates the missing steps of a path and sets the value', () => {
    const target: Record<string, unknown> = { a: { keep: 1 } }
    JSONUtils.createPathInObject(target, 'a.b.c', 'value')
    expect(target).toEqual({ a: { keep: 1, b: { c: 'value' } } })
  })

  it.each(['__proto__.polluted', 'a.__proto__.polluted', 'constructor.prototype.polluted', 'a.prototype'])(
    'does not change the object for the unsafe path %s',
    path => {
      const target: Record<string, unknown> = { a: {} }
      JSONUtils.createPathInObject(target, path, 'value')
      expect(Object.getPrototypeOf(target)).toBe(Object.prototype)
      expect(Object.getPrototypeOf(target.a)).toBe(Object.prototype)
      expect(target).toEqual({ a: {} })
      expect(Object.keys(target)).toEqual(['a'])
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    }
  )
})
