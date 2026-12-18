import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import App from './App.vue'
import AccountDetails from './views/AccountDetails.vue'

const vuetify = createVuetify()

const TOKEN = `h.${btoa(JSON.stringify({ sub: 'idp-1' }))}.s`

function stubApi(configs: Record<string, string>, groups: Record<string, unknown> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const body = url.includes('/user-group/list')
        ? groups
        : url.includes('/usermgmt/api/me')
          ? { id: 'u1', username: 'admin' }
          : configs
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
    }),
  )
}

async function mountApp(hash: string) {
  window.location.hash = hash
  const wrapper = mount(App, {
    props: {
      authContext: {
        user: { id: 'u1', username: 'admin', email: 'admin@d2e.local', permissions: [] },
      },
      getToken: () => Promise.resolve(TOKEN),
    },
    global: { plugins: [vuetify] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const assign = vi.fn()

beforeEach(() => {
  vi.stubGlobal('location', { ...window.location, assign, replace: vi.fn((h: string) => (window.location.hash = h)) })
})

afterEach(() => {
  vi.unstubAllGlobals()
  assign.mockReset()
  document.body.innerHTML = ''
})

describe('App', () => {
  it('shows the account details with the user name and email', async () => {
    stubApi({})
    const wrapper = await mountApp('#/plugins/account/details')
    expect(wrapper.text()).toContain('Account details')
    expect(wrapper.text()).toContain('admin')
    expect(wrapper.text()).toContain('admin@d2e.local')
  })

  it('confirms a password change with an alert at the top right of the page', async () => {
    stubApi({})
    const wrapper = await mountApp('#/plugins/account/details')
    wrapper.findComponent(AccountDetails).vm.$emit('passwordUpdated')
    await flushPromises()
    const toast = wrapper.find('.account__toast')
    expect(toast.attributes('role')).toBe('status')
    expect(toast.text()).toBe('Your password has been updated successfully')
  })

  it('does not show the email as the name when the account lookup fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url.includes('/usermgmt/api/me')
            ? new Response('{}', { status: 500 })
            : new Response(JSON.stringify({}), { status: 200 }),
        ),
      ),
    )
    const wrapper = await mountApp('#/plugins/account/details')
    const values = wrapper.findAll('.account-details__field dd').map(dd => dd.text())
    expect(values[0]).toBe('-')
    expect(values[1]).toBe('admin@d2e.local')
  })

  it('hides the legal section when no legal text is enabled', async () => {
    stubApi({ 'terms-of-use-display': '0' })
    const wrapper = await mountApp('#/plugins/account/details')
    expect(wrapper.text()).not.toContain('Legal texts')
  })

  it('lists only the enabled legal texts', async () => {
    stubApi({ 'terms-of-use-display': '1', 'terms-of-use': 'Hello', 'imprint-display': '1' })
    const wrapper = await mountApp('#/plugins/account/details')
    const items = wrapper.findAll('.d2e-side-menu__item').map(item => item.text())
    expect(items).toEqual(['Account details', 'Terms of use', 'Imprint'])
  })

  it('renders a legal text as markdown', async () => {
    stubApi({ 'terms-of-use-display': '1', 'terms-of-use': '**Bold** terms' })
    const wrapper = await mountApp('#/plugins/account/terms-of-use')
    expect(wrapper.find('.legal-text strong').text()).toBe('Bold')
  })

  it('shows the empty state for an enabled legal text without content', async () => {
    stubApi({ 'imprint-display': '1', imprint: '  ' })
    const wrapper = await mountApp('#/plugins/account/imprint')
    expect(wrapper.text()).toContain('Imprint documents will appear here once configured')
  })

  it('sends a disabled legal text back to account details', async () => {
    stubApi({ 'privacy-policy-display': '0' })
    await mountApp('#/plugins/account/privacy-policy')
    expect(window.location.replace).toHaveBeenCalledWith('#/plugins/account/details')
  })

  it('lists no portals for a user without a portal role', async () => {
    stubApi({})
    const wrapper = await mountApp('#/plugins/account/details')
    expect(wrapper.text()).not.toContain('Portal')
  })

  it('lists the ETL portal for an ETL mapping contributor', async () => {
    stubApi({}, { alp_role_etl_mapping_contributor: true })
    const wrapper = await mountApp('#/plugins/account/details')
    expect(wrapper.text()).toContain('Go to ETL portal')
    expect(wrapper.text()).not.toContain('Go to admin portal')
  })

  it('opens a portal from the side menu footer', async () => {
    stubApi({}, { alp_role_system_admin: true })
    const wrapper = await mountApp('#/plugins/account/details')
    expect(fetch).toHaveBeenCalledWith('/d2e/usermgmt/api/user-group/list', expect.objectContaining({
      body: JSON.stringify({ userId: 'idp-1' }),
    }))
    const portal = (label: string) => wrapper.findAll('.d2e-side-menu__footer button').find(b => b.text() === label)!
    await portal('Go to admin portal').trigger('click')
    expect(assign).toHaveBeenCalledWith('/d2e/portal/systemadmin')
    await portal('Go to ETL portal').trigger('click')
    expect(assign).toHaveBeenCalledWith('/d2e/portal/etl')
  })

  it('lists the Researcher portal first for a researcher who is also an admin', async () => {
    stubApi({}, { alp_role_study_researcher: ['d1'], alp_role_user_admin: true })
    const wrapper = await mountApp('#/plugins/account/details')
    const labels = wrapper.findAll('.d2e-side-menu__footer button').map(b => b.text())
    expect(labels).toEqual(['Go to researcher portal', 'Go to admin portal', 'Go to ETL portal'])
    await wrapper.find('.d2e-side-menu__footer button').trigger('click')
    expect(assign).toHaveBeenCalledWith('/atlas/')
  })

  it('sends sign out to the portal logout instead of rendering the page', async () => {
    stubApi({})
    const wrapper = await mountApp('#/plugins/account/sign-out')
    expect(window.location.replace).toHaveBeenCalledWith('/d2e/portal/logout')
    expect(wrapper.find('.account').exists()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('signs a deleted account out through the portal logout and tells the portal', async () => {
    stubApi({})
    const wrapper = await mountApp('#/plugins/account/details')
    wrapper.findComponent(AccountDetails).vm.$emit('account-deleted')
    expect(sessionStorage.getItem('d2e_account_deleted')).toBe('1')
    expect(window.location.replace).toHaveBeenCalledWith('/d2e/portal/logout')
    sessionStorage.clear()
  })

  it('ends the trex session for a deleted account that signed in through Atlas and keeps the flag', async () => {
    stubApi({})
    localStorage.setItem('atlas_id_token', 'id-tok')
    localStorage.setItem('atlas_oidc_cfg', JSON.stringify({ endSessionEndpoint: '/trex/oidc/oauth2/end-session', clientId: 'c1' }))
    const wrapper = await mountApp('#/plugins/account/details')
    wrapper.findComponent(AccountDetails).vm.$emit('account-deleted')
    const calls = vi.mocked(window.location.replace).mock.calls
    const url = new URL(calls[calls.length - 1][0] as string)
    expect(url.pathname).toBe('/trex/oidc/oauth2/end-session')
    expect(url.searchParams.get('id_token_hint')).toBe('id-tok')
    expect(localStorage.getItem('atlas_id_token')).toBeNull()
    expect(sessionStorage.getItem('d2e_account_deleted')).toBe('1')
    sessionStorage.clear()
  })

  it('follows a route change made by the Atlas router while mounted', async () => {
    stubApi({})
    await mountApp('#/plugins/account/details')
    window.location.hash = '#/plugins/account/sign-out'
    window.dispatchEvent(new Event('single-spa:routing-event'))
    await flushPromises()
    expect(window.location.replace).toHaveBeenCalledWith('/d2e/portal/logout')
  })
})
