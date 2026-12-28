import { afterEach, describe, expect, it } from 'vitest'
import { ATLAS_DATA_SOURCES_HASH, browseDataSources } from '../browseDataSources'

describe('browseDataSources', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it("opens Atlas3's own Data Sources page through its hash route", () => {
    window.history.replaceState(null, '', '/atlas/#/plugins/patient-analytics/')
    browseDataSources()
    expect(window.location.hash).toBe(ATLAS_DATA_SOURCES_HASH)
    expect(window.location.pathname).toBe('/atlas/')
  })
})
