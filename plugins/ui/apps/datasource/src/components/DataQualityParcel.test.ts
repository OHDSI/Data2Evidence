import { describe, it, expect, vi, beforeEach } from 'vitest'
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
    update: vi.fn(async (_props: unknown) => {}),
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

const sent = (props: unknown) => (props as { hostContext: { sourceKey: string; itemId: string } }).hostContext

describe('DataQualityParcel', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mounts the plugin with the source and view', async () => {
    const { mountParcel, finish } = fakeParcel()
    render(mountParcel)
    await flushPromises()
    finish()
    await flushPromises()
    expect(sent(mountParcel.mock.calls[0][1])).toMatchObject({ sourceKey: 'a', itemId: 'dashboard' })
  })

  it('sends a view change made while mounting once mounted', async () => {
    const { handle, mountParcel, finish } = fakeParcel()
    const wrapper = render(mountParcel)
    await flushPromises()
    await wrapper.setProps({ itemId: 'checks' })
    finish()
    await flushPromises()
    const calls = handle.update.mock.calls
    expect(sent(calls[calls.length - 1][0])).toMatchObject({ sourceKey: 'a', itemId: 'checks' })
  })

  it('unmounts a parcel that finishes mounting after the component is gone', async () => {
    const { handle, mountParcel, finish } = fakeParcel()
    const wrapper = render(mountParcel)
    await flushPromises()
    wrapper.unmount()
    finish()
    await flushPromises()
    expect(handle.unmount).toHaveBeenCalledTimes(1)
  })

  it('shows an error without mountParcel', async () => {
    const wrapper = render(undefined)
    await flushPromises()
    expect(wrapper.find('[data-testid="d2e-datasource-dq-error"]').exists()).toBe(true)
  })
})
