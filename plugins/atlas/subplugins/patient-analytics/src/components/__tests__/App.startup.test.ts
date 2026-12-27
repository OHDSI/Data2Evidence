import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createStore } from 'vuex'
import { vi } from 'vitest'
import { usePortalContextStore } from '../../stores/portalContext'

vi.mock('../../composables/useDeepLink', () => ({
  useDeepLink: () => ({
    processDeepLink: () => Promise.resolve(),
  }),
}))

vi.mock('../../components/PatientAnalytics.vue', () => ({
  default: {
    name: 'patientanalytics',
    template: '<div data-test="patientanalytics" />',
  },
}))

vi.mock('../../components/NotificationStack.vue', () => ({
  default: {
    name: 'NotificationStack',
    template: '<div data-test="notifications" />',
  },
}))

vi.mock('../../components/SplashScreen.vue', () => ({
  default: {
    name: 'SplashScreen',
    template: '<div data-test="splash" />',
  },
}))

vi.mock('../../components/NoDataSourceState.vue', () => ({
  default: {
    name: 'NoDataSourceState',
    template: '<div data-test="no-data-source" />',
  },
}))

vi.mock('../../components/UnsavedChangesDialog.vue', () => ({
  default: {
    name: 'UnsavedChangesDialog',
    template: '<div data-test="unsaved-changes" />',
  },
}))

describe('App startup', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  const createVuexStore = ({
    initialLoad = true,
    datasetReloadInProgress = false,
    noDataSourceAvailable = false,
    configLoadFailed = false,
  } = {}) =>
    createStore({
      getters: {
        getConfigSelectionDialogState: () => ({ show: false }),
        getInitialLoad: () => initialLoad,
        getDatasetReloadInProgress: () => datasetReloadInProgress,
        getNoDataSourceAvailable: () => noDataSourceAvailable,
        getConfigLoadFailed: () => configLoadFailed,
      },
      actions: {
        requestMriConfig: () => Promise.resolve(),
        setDataset: () => undefined,
        setDatasetReleaseId: () => undefined,
        toggleConfigSelectionDialog: () => undefined,
        setFireRequest: () => undefined,
        refreshPatientCount: () => undefined,
        setLocale: () => undefined,
      },
      mutations: {
        RESET_DATASET_CACHE: () => undefined,
      },
    })

  it('mounts patientanalytics while initial load splash is visible', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)

    const portalContext = usePortalContextStore()
    portalContext.applyProps({
      datasetId: 'dataset-1',
      releaseId: 'release-1',
    })

    const App = (await import('../../App.vue')).default
    const wrapper = mount(App as any, {
      global: {
        plugins: [pinia, createVuexStore()],
      },
    })

    expect(wrapper.find('[data-test="patientanalytics"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="splash"]').exists()).toBe(true)
  })

  it('shows splash during dataset reload after initial load', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)

    const portalContext = usePortalContextStore()
    portalContext.applyProps({
      datasetId: 'dataset-1',
      releaseId: 'release-1',
    })

    const App = (await import('../../App.vue')).default
    const wrapper = mount(App as any, {
      global: {
        plugins: [pinia, createVuexStore({ initialLoad: false, datasetReloadInProgress: true })],
      },
    })

    expect(wrapper.find('[data-test="patientanalytics"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="splash"]').exists()).toBe(true)
  })

  const mountWith = async (options: Parameters<typeof createVuexStore>[0]) => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const App = (await import('../../App.vue')).default
    return mount(App as any, { global: { plugins: [pinia, createVuexStore(options)] } })
  }

  it('shows the no-data-source state instead of the splash when there is no data source', async () => {
    const wrapper = await mountWith({ noDataSourceAvailable: true })

    expect(wrapper.find('[data-test="no-data-source"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="splash"]').exists()).toBe(false)
  })

  it('shows the no-data-source state after a switch to a data source without a config', async () => {
    const wrapper = await mountWith({ initialLoad: false, noDataSourceAvailable: true })

    expect(wrapper.find('[data-test="no-data-source"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="patientanalytics"]').attributes('style')).toContain('display: none')
  })

  it('hides the splash when loading the config failed', async () => {
    const wrapper = await mountWith({ configLoadFailed: true })

    expect(wrapper.find('[data-test="splash"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="no-data-source"]').exists()).toBe(false)
  })

  it('keeps the splash and no empty state while still loading', async () => {
    const wrapper = await mountWith({})

    expect(wrapper.find('[data-test="splash"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="no-data-source"]').exists()).toBe(false)
  })
})
