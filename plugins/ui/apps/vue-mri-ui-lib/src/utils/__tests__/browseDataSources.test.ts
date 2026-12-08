import { afterEach, describe, expect, it, vi } from 'vitest'
import { ATLAS_DATA_SOURCES_HASH, browseDataSources, dataSourcesPath } from '../browseDataSources'

describe('dataSourcesPath', () => {
  it('goes to the researcher data source list from the portal', () => {
    expect(dataSourcesPath('/portal/researcher/pa')).toBe('/portal/researcher/overview')
  })

  it('keeps a prefix before /portal', () => {
    expect(dataSourcesPath('/d2e/portal/researcher/pa')).toBe('/d2e/portal/researcher/overview')
  })
})

describe('browseDataSources', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/')
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("opens Atlas3's own Data Sources page through its hash route", () => {
    vi.stubEnv('VITE_ATLAS_HOSTED', 'true')
    window.history.replaceState(null, '', '/atlas/#/plugins/patient-analytics/')
    browseDataSources()
    expect(window.location.hash).toBe(ATLAS_DATA_SOURCES_HASH)
    expect(window.location.pathname).toBe('/atlas/')
  })

  it('navigates the portal in place and tells its router', () => {
    vi.stubEnv('VITE_ATLAS_HOSTED', 'false')
    window.history.replaceState(null, '', '/d2e/portal/researcher/pa')
    const onPopState = vi.fn()
    window.addEventListener('popstate', onPopState)
    browseDataSources()
    window.removeEventListener('popstate', onPopState)

    expect(window.location.pathname).toBe('/d2e/portal/researcher/overview')
    expect(onPopState).toHaveBeenCalledTimes(1)
  })
})
