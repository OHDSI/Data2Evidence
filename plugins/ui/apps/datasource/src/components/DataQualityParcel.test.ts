import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import { buildVuetifyOptions } from '@ohdsi/atlas-ui'
import DataQualityParcel from './DataQualityParcel.vue'

vi.mock('../utils/pluginParcel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/pluginParcel')>()),
  injectPluginStyle: () => Promise.resolve(),
}))

function fakeParcel() {
  let finish!: () => void
  let state = 'MOUNTING'
  const handle = {
    mountPromise: new Promise<void>(resolve => { finish = () => { state = 'MOUNTED'; resolve() } }),
    unmount: vi.fn(async () => { state = 'NOT_MOUNTED' }),
    getStatus: () => state,
  }
  const mountParcel = vi.fn((_config: unknown, _props: Record<string, unknown>) => handle)
  return { handle, mountParcel, finish: () => finish() }
}

const render = (mountParcel: unknown) =>
  mount(DataQualityParcel, {
    props: { sourceKey: 'a', itemId: 'dashboard' },
    global: {
      plugins: [createVuetify(buildVuetifyOptions())],
      provide: { pluginProps: { mountParcel, getToken: async () => 't' } },
    },
  })

describe('DataQualityParcel', () => {
  it('unmounts a parcel that finishes mounting after the component is gone', async () => {
    const { handle, mountParcel, finish } = fakeParcel()
    const wrapper = render(mountParcel)
    await flushPromises()
    wrapper.unmount()
    finish()
    await flushPromises()
    expect(handle.unmount).toHaveBeenCalledTimes(1)
  })
})
