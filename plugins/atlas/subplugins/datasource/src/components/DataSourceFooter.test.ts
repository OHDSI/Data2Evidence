import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import DataSourceFooter from './DataSourceFooter.vue'
import * as systemPortal from '../api/systemPortal'

const mountWith = async (links: systemPortal.FooterLink[] | null | Error) => {
  const spy = vi.spyOn(systemPortal, 'getPublicFooterLinks')
  if (links instanceof Error) spy.mockRejectedValue(links)
  else spy.mockResolvedValue(links)
  const w = mount(DataSourceFooter)
  await flushPromises()
  return w
}

const linkTexts = (w: Awaited<ReturnType<typeof mountWith>>) =>
  w.findAll('[data-testid^="footer-link-"]').map(l => l.text())

describe('DataSourceFooter', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows the D2E release version from the root package.json', async () => {
    const w = await mountWith(null)
    expect(w.get('[data-testid="footer-version"]').text()).toBe(`Data2Evidence ${__D2E_VERSION__}`)
  })

  it('falls back to Documentation/Slack/GitHub when no links are configured', async () => {
    const w = await mountWith(null)
    expect(linkTexts(w)).toEqual(['Documentation', 'Slack', 'GitHub'])
    expect(w.get('[data-testid="footer-link-0"]').attributes('href')).toBe(
      'https://data2evidence.org/docs/getting_started/',
    )
  })

  it('falls back to the default links when the config cannot be loaded', async () => {
    const w = await mountWith(new Error('boom'))
    expect(linkTexts(w)).toEqual(['Documentation', 'Slack', 'GitHub'])
  })

  it('renders only switched-on links with text, in the configured order, opening in a new tab', async () => {
    const w = await mountWith([
      { show: false, text: 'Hidden', url: 'https://hidden.example' },
      { show: true, text: 'GitHub', url: 'https://github.com/OHDSI/Data2Evidence' },
      { show: true, text: '', url: 'https://no-text.example' },
      { show: true, text: 'Slack', url: 'https://data2evidence.slack.com' },
    ])
    expect(linkTexts(w)).toEqual(['GitHub', 'Slack'])
    const a = w.get('[data-testid="footer-link-0"]')
    expect(a.element.tagName).toBe('A')
    expect(a.attributes('href')).toBe('https://github.com/OHDSI/Data2Evidence')
    expect(a.attributes('target')).toBe('_blank')
    expect(a.attributes('rel')).toContain('noopener')
  })

  it('renders plain text for a link without a safe http(s) URL', async () => {
    const w = await mountWith([
      { show: true, text: 'No URL', url: '' },
      { show: true, text: 'Script', url: 'javascript:alert(1)' },
    ])
    for (const i of [0, 1]) {
      const el = w.get(`[data-testid="footer-link-${i}"]`)
      expect(el.element.tagName).toBe('SPAN')
      expect(el.attributes('href')).toBeUndefined()
    }
  })

  it('leaves the right side empty when every link is switched off', async () => {
    const w = await mountWith([{ show: false, text: 'Docs', url: 'https://docs.example' }])
    expect(linkTexts(w)).toEqual([])
    expect(w.find('.ds-footer__links').exists()).toBe(true)
  })
})
