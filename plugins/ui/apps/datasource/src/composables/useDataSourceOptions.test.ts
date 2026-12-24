import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { useDataSourceOptions } from './useDataSourceOptions'

const getPublicDatasetList = vi.fn()
const fetchResearcherSources = vi.fn()

vi.mock('../api/systemPortal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/systemPortal')>()),
  getPublicDatasetList: () => getPublicDatasetList(),
}))
vi.mock('./useDataSourceCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./useDataSourceCatalog')>()),
  fetchResearcherSources: (...args: unknown[]) => fetchResearcherSources(...args),
}))
vi.mock('../utils/jwt', () => ({ getIdpUserId: (t: string | null) => (t ? 'idp-user' : null) }))

describe('useDataSourceOptions', () => {
  beforeEach(() => {
    getPublicDatasetList.mockReset()
    fetchResearcherSources.mockReset()
  })

  it('lists public datasets as no-access when signed out', async () => {
    getPublicDatasetList.mockResolvedValue([{ id: 'p1', type: 'webapi', visibilityStatus: '', dataModel: 'omop', studyDetail: { name: 'Public one' } }])
    const opts = useDataSourceOptions(() => null)
    await flushPromises()
    expect(fetchResearcherSources).not.toHaveBeenCalled()
    expect(opts.sources.value).toEqual([expect.objectContaining({ id: 'p1', name: 'Public one', access: 'no-access', isPublic: true })])
    expect(opts.loading.value).toBe(false)
  })

  it('reloads when the token changes', async () => {
    fetchResearcherSources.mockResolvedValue([])
    const token = ref<string | null>('t1')
    useDataSourceOptions(() => token.value)
    await flushPromises()
    token.value = 't2'
    await flushPromises()
    expect(fetchResearcherSources.mock.calls.map(c => c[0])).toEqual(['t1', 't2'])
  })
})
