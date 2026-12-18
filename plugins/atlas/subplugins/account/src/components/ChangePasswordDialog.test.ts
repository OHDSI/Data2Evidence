import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import ChangePasswordDialog from './ChangePasswordDialog.vue'
import { meetsAllRules } from '../utils/password'

const vuetify = createVuetify()

function mountDialog() {
  return mount(ChangePasswordDialog, {
    props: { modelValue: true, getToken: () => Promise.resolve('token') },
    global: { plugins: [vuetify] },
    attachTo: document.body,
  })
}

const inputs = () => [...document.querySelectorAll<HTMLInputElement>('.change-password input')]
const submitButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Change password')!

async function type(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

describe('ChangePasswordDialog', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('ticks each rule and enables the button only when all four are met', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    const [oldPassword, password] = inputs()
    await type(oldPassword, 'old-secret')

    await type(password, 'abcdefg1')
    expect(document.querySelectorAll('.change-password__rule--met')).toHaveLength(3)
    expect(submitButton().disabled).toBe(true)

    await type(password, 'abcdefg1!')
    expect(document.querySelectorAll('.change-password__rule--met')).toHaveLength(4)
    expect(submitButton().disabled).toBe(false)
    wrapper.unmount()
  })

  it('generates a password that meets every rule and shows it', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    const generate = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Generate')!
    generate.click()
    await flushPromises()
    const password = inputs()[1]
    expect(password.type).toBe('text')
    expect(meetsAllRules(password.value)).toBe(true)
    wrapper.unmount()
  })

  it('names each password toggle by what it will do', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    const toggles = () => [...document.querySelectorAll('.change-password button[aria-label]')].map(b => b.getAttribute('aria-label'))
    expect(toggles()).toEqual(['Show password', 'Show password'])
    ;(document.querySelectorAll<HTMLButtonElement>('.change-password button[aria-label]')[1]).click()
    await flushPromises()
    expect(toggles()).toEqual(['Show password', 'Hide password'])
    expect(inputs()[1].type).toBe('text')
    wrapper.unmount()
  })

  it('shows the failure in a banner under the title', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('', { status: 500 }))))
    const wrapper = mountDialog()
    await flushPromises()
    const [oldPassword, password] = inputs()
    await type(oldPassword, 'old-secret')
    await type(password, 'abcdefg1!')
    submitButton().click()
    await flushPromises()
    expect(document.querySelector('.change-password__alert')?.textContent).toContain(
      'Unable to update password. Please try again.',
    )
    wrapper.unmount()
  })
})
