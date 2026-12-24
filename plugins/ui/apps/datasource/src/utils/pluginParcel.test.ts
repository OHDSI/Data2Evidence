import { describe, it, expect } from 'vitest'
import { dataQualityParcelProps, pluginBaseUrl } from './pluginParcel'

describe('pluginParcel', () => {
  it('finds a sibling plugin next to ours', () => {
    expect(pluginBaseUrl('data-quality', '/atlas/plugins/datasources/', 'https://h/atlas/'))
      .toBe('https://h/atlas/plugins/data-quality/')
    expect(pluginBaseUrl('data-quality', './plugins/datasources', 'https://h/atlas/index.html'))
      .toBe('https://h/atlas/plugins/data-quality/')
  })

  it('falls back to the d2e Atlas path', () => {
    expect(pluginBaseUrl('data-quality', undefined, 'https://h/x/')).toBe('https://h/atlas/plugins/data-quality/')
  })

  it('sends the datasource-sidebar host context', () => {
    const el = document.createElement('div')
    const getToken = async () => 't'
    expect(dataQualityParcelProps({ sourceKey: 'ds-1', itemId: 'checks', getToken }, el)).toMatchObject({
      name: 'data-quality',
      domElement: el,
      getToken,
      hostContext: { surface: 'datasource-sidebar', itemId: 'checks', sourceKey: 'ds-1' },
    })
  })
})
