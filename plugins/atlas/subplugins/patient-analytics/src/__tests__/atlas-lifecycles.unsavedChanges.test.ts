import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

const isDirty = ref(false)

vi.mock('../lifecycles', () => ({
  bootstrap: vi.fn(),
  mount: vi.fn().mockResolvedValue('mounted'),
  unmount: vi.fn().mockResolvedValue(undefined),
  update: vi.fn().mockResolvedValue('updated'),
}))
vi.mock('../composables/useUnsavedChanges', () => ({ useUnsavedChanges: () => ({ isDirty }) }))

import { mount, unmount } from '../atlas-lifecycles'

const mountWithBus = async () => {
  const send = vi.fn()
  await mount({ messageBus: { send, request: vi.fn() }, domElement: document.createElement('div') })
  return send
}

describe('atlas-lifecycles: unsaved changes', () => {
  beforeEach(() => {
    isDirty.value = false
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] } as unknown as Response))
  })

  afterEach(async () => {
    await unmount({})
    vi.unstubAllGlobals()
  })

  it('tells Atlas3 while the exploration has unsaved changes', async () => {
    const send = await mountWithBus()

    isDirty.value = true
    await nextTick()
    expect(send).toHaveBeenLastCalledWith('navigation:setDirty', { dirty: true })

    isDirty.value = false
    await nextTick()
    expect(send).toHaveBeenLastCalledWith('navigation:setDirty', { dirty: false })
  })

  it('stops reporting after unmount, and reports to the new bus after a remount', async () => {
    const first = await mountWithBus()
    await unmount({})
    first.mockClear()

    const second = await mountWithBus()
    isDirty.value = true
    await nextTick()

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenLastCalledWith('navigation:setDirty', { dirty: true })
  })
})
