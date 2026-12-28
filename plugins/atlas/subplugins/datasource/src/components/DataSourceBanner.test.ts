import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import DataSourceBanner from './DataSourceBanner.vue'

const pending = (w: ReturnType<typeof mount>) => w.get('[data-testid="ds-banner"]').classes('ds-banner--pending')

describe('DataSourceBanner', () => {
  it('keeps the banner hidden until the config and logo are loaded', async () => {
    const wrapper = mount(DataSourceBanner, { props: {} })
    expect(pending(wrapper)).toBe(true)
    expect(wrapper.find('[data-testid="ds-banner-logo"]').exists()).toBe(false)

    await wrapper.setProps({ title: 'Data2Evidence', description: 'Full tagline', logoUrl: '/logo-a.svg' })
    expect(pending(wrapper)).toBe(true)

    await wrapper.get('[data-testid="ds-banner-logo"]').trigger('load')
    expect(pending(wrapper)).toBe(false)
  })

  it('shows a previously loaded logo immediately on remount', () => {
    const wrapper = mount(DataSourceBanner, {
      props: { title: 'Data2Evidence', description: 'Full tagline', logoUrl: '/logo-a.svg' },
    })
    expect(pending(wrapper)).toBe(false)
  })

  it('reveals the banner when the logo fails to load', async () => {
    const wrapper = mount(DataSourceBanner, {
      props: { title: 'Data2Evidence', description: 'Full tagline', logoUrl: '/logo-broken.svg' },
    })
    expect(pending(wrapper)).toBe(true)
    await wrapper.get('[data-testid="ds-banner-logo"]').trigger('error')
    expect(pending(wrapper)).toBe(false)
  })

  it('renders the description as Markdown', () => {
    const wrapper = mount(DataSourceBanner, {
      props: { title: 'Data2Evidence', description: 'Read **this** and [the guide](https://example.org/guide).' },
    })
    const desc = wrapper.get('[data-testid="ds-banner-desc"]')
    expect(desc.find('strong').text()).toBe('this')
    expect(desc.get('a').attributes('href')).toBe('https://example.org/guide')
    expect(desc.text()).not.toContain('**')
    expect(desc.text()).not.toContain('](')
  })

  it('does not render raw HTML in the description', () => {
    const wrapper = mount(DataSourceBanner, {
      props: { title: 'Data2Evidence', description: '<img src=x onerror="alert(1)"> plain' },
    })
    const desc = wrapper.get('[data-testid="ds-banner-desc"]')
    expect(desc.find('img').exists()).toBe(false)
    expect(desc.text()).toContain('plain')
  })
})
