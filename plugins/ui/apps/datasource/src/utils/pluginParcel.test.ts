import { describe, it, expect } from 'vitest'
import { injectPluginStyle } from './pluginParcel'

describe('pluginParcel', () => {
  it('does not wait forever on a stylesheet link another loader already added', async () => {
    const link = Object.assign(document.createElement('link'), { id: 'plugin-style-x', rel: 'stylesheet' })
    document.head.appendChild(link)
    await expect(injectPluginStyle('x', '/x/style.css', 10)).resolves.toBeUndefined()
    expect(document.querySelectorAll('#plugin-style-x')).toHaveLength(1)
    link.remove()
  })
})
