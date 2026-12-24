import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { createVuetify } from 'vuetify'
import { buildVuetifyOptions } from '@ohdsi/atlas-ui'
import DataSourcePage from './DataSourcePage.vue'
import type { DataSourceCardVM } from '../composables/useDataSourceCatalog'
import { buildSidebar } from '../utils/sidebar'

const sources = ref<DataSourceCardVM[]>([])

vi.mock('../composables/useDataSourceOptions', () => ({
  useDataSourceOptions: () => ({ sources, loading: ref(false), reload: vi.fn() }),
}))
vi.mock('../composables/useSidebarGroups', () => ({
  useSidebarGroups: () => computed(() => buildSidebar({
    plugins: [
      { id: 'datasources', mountPoints: [{ id: 'description', surface: 'datasource-sidebar', name: 'Description', group: 'Overview', insertBefore: 'dashboard' }] },
      { id: 'data-quality', mountPoints: [{ id: 'dashboard', surface: 'datasource-sidebar', name: 'Data quality dashboard', group: 'Data quality' }] },
    ],
  })),
}))

const source = (over: Partial<DataSourceCardVM>): DataSourceCardVM => ({
  id: 'ds', name: 'DS', description: '', subjectCount: '', publishedDate: '', sourceType: '', version: '',
  isPublic: false, access: 'approved', canViewReports: false, canViewDataQuality: true, hasWebApiSource: false, ...over,
})

const DQ = 'plugin:data-quality:dashboard'

async function mountPage(report: string | null) {
  const wrapper = mount(DataSourcePage, {
    props: { sourceKey: 'ds', report, token: null },
    global: {
      plugins: [createVuetify(buildVuetifyOptions())],
      stubs: { DataQualityParcel: true, DataSourceDescription: true, DataSourcePicker: true },
    },
  })
  await flushPromises()
  return wrapper
}

describe('DataSourcePage', () => {
  it('shows data quality on this page for a source without a WebAPI source', async () => {
    sources.value = [source({})]
    const wrapper = await mountPage(DQ)
    expect(wrapper.findComponent({ name: 'DataQualityParcel' }).props()).toEqual({ sourceKey: 'ds', itemId: 'dashboard' })
    expect(wrapper.findComponent({ name: 'DataSourceDescription' }).exists()).toBe(false)
  })

  it('falls back to Description for a WebAPI source or without data quality access', async () => {
    for (const over of [{ hasWebApiSource: true, canViewReports: true }, { canViewDataQuality: false, access: 'no-access' as const }]) {
      sources.value = [source(over)]
      const wrapper = await mountPage(DQ)
      expect(wrapper.findComponent({ name: 'DataQualityParcel' }).exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'DataSourceDescription' }).exists()).toBe(true)
    }
  })

  it('opens data quality on this page from the sidebar', async () => {
    sources.value = [source({})]
    const wrapper = await mountPage(null)
    await wrapper.get(`[data-testid="d2e-datasource-sidebar-${DQ}"]`).trigger('click')
    expect(window.location.hash).toBe(`#/plugins/datasources/ds/${DQ}`)
  })
})
