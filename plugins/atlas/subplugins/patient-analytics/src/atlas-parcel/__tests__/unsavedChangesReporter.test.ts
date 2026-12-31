import { describe, expect, it, vi } from 'vitest'
import { computed, nextTick, reactive, ref } from 'vue'
import { SET_DIRTY_MESSAGE, reportUnsavedChanges } from '../unsavedChangesReporter'

const dirtyStates = (send: ReturnType<typeof vi.fn>) => send.mock.calls.map(([, payload]) => payload.dirty)

describe('reportUnsavedChanges', () => {
  it('tells the host the current state at once, and each change after that', async () => {
    const send = vi.fn()
    const dirty = ref(false)

    reportUnsavedChanges(
      { send },
      computed(() => dirty.value)
    )
    dirty.value = true
    await nextTick()
    dirty.value = false
    await nextTick()

    expect(send.mock.calls.every(([type]) => type === SET_DIRTY_MESSAGE)).toBe(true)
    expect(dirtyStates(send)).toEqual([false, true, false])
  })

  it('does not read the state in the middle of a mutation', async () => {
    const send = vi.fn()
    const model = reactive({ ids: [] as string[], cards: {} as Record<string, { props: { dirty: boolean } }> })
    // Like the store getters: throws while an id has no card yet.
    reportUnsavedChanges(
      { send },
      computed(() => model.ids.some(id => model.cards[id].props.dirty))
    )

    expect(() => {
      model.ids.push('a')
      model.cards.a = { props: { dirty: true } }
    }).not.toThrow()
    await nextTick()

    expect(send).toHaveBeenLastCalledWith('navigation:setDirty', { dirty: true })
  })

  it('clears the flag and stops reporting when it is stopped', async () => {
    const send = vi.fn()
    const dirty = ref(true)
    const stop = reportUnsavedChanges({ send }, dirty)

    stop()
    dirty.value = false
    await nextTick()
    dirty.value = true
    await nextTick()

    expect(dirtyStates(send)).toEqual([true, false])
  })

  it('does nothing for a host that has no message bus', () => {
    const dirty = ref(true)

    expect(() => reportUnsavedChanges(undefined, dirty)()).not.toThrow()
    expect(() => reportUnsavedChanges({}, dirty)()).not.toThrow()
  })
})
