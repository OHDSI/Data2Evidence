import { describe, expect, it } from 'vitest'
import { isSameExploration, shouldRestoreOnLeave } from '../filterSummaryRestore'

const saved = { bmkId: 'a', bookmarkname: 'A' }
const renamed = { bmkId: 'a', bookmarkname: 'A renamed' }
const other = { bmkId: 'b', bookmarkname: 'B' }
const unsaved = { bookmarkname: 'New', isNew: true }

describe('isSameExploration', () => {
  it.each([
    ['the same object', saved, saved, true],
    ['a renamed exploration', saved, renamed, true],
    ['another exploration', saved, other, false],
    ['none at open and none now', null, null, true],
    ['none at open and one now', null, saved, false],
    ['one at open and none now', saved, null, false],
    ['the same new exploration', unsaved, unsaved, true],
    ['another new exploration', unsaved, { ...unsaved }, false],
    ['two new explorations with a null bmkId', { bmkId: null }, { bmkId: null }, false],
    ['a new exploration and a saved one', unsaved, saved, false],
  ])('compares %s', (_case, owner, active, expected) => {
    expect(isSameExploration(owner, active)).toBe(expected)
  })
})

describe('shouldRestoreOnLeave', () => {
  const unedited = { loadedFilters: '{"cards":[]}', currentFilters: '{"cards":[]}' }

  it.each([
    ['the same exploration', saved, saved, true],
    ['a renamed exploration', saved, renamed, true],
    ['the same new exploration', unsaved, unsaved, true],
    ['another exploration', saved, other, false],
    ['none at open and none now', null, null, false],
    ['none at open and one now', null, saved, false],
    ['one at open and none now', saved, null, false],
  ])('decides for %s with unedited filters', (_case, owner, active, expected) => {
    expect(shouldRestoreOnLeave({ owner, active, ...unedited })).toBe(expected)
  })

  it('keeps filters that were edited while the summary was open', () => {
    expect(
      shouldRestoreOnLeave({ owner: saved, active: saved, ...unedited, currentFilters: '{"cards":["age"]}' })
    ).toBe(false)
  })

  it('restores when the summary did not finish loading', () => {
    expect(shouldRestoreOnLeave({ owner: saved, active: saved, ...unedited, loadedFilters: null })).toBe(true)
  })

  it('does not restore over another exploration when the summary did not finish loading', () => {
    expect(shouldRestoreOnLeave({ owner: saved, active: other, ...unedited, loadedFilters: null })).toBe(false)
  })
})
