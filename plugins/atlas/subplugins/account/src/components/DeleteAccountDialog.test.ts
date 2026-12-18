import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import DeleteAccountDialog from './DeleteAccountDialog.vue'

const vuetify = createVuetify()

// While busy the button shows a spinner instead of its label, so it is found by position.
const deleteButton = () => [...document.querySelectorAll<HTMLButtonElement>('.d2e-dialog__actions button')][1]

function mountDialog(status: number) {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(status === 204 ? null : '', { status }))))
  return mount(DeleteAccountDialog, {
    props: { modelValue: true, getToken: () => Promise.resolve('token') },
    global: { plugins: [vuetify] },
    attachTo: document.body,
  })
}

describe('DeleteAccountDialog', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('stays busy after the account is deleted, so it cannot be deleted twice', async () => {
    const wrapper = mountDialog(204)
    await flushPromises()
    deleteButton().click()
    await flushPromises()
    deleteButton().click()
    await flushPromises()
    expect(wrapper.emitted('deleted')).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('lets the user try again when the delete fails', async () => {
    const wrapper = mountDialog(500)
    await flushPromises()
    deleteButton().click()
    await flushPromises()
    expect(wrapper.emitted('deleted')).toBeUndefined()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Unable to delete your account')
    deleteButton().click()
    await flushPromises()
    expect(fetch).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})
