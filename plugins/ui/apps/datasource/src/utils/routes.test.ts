import { describe, it, expect } from 'vitest'
import { dataQualityItemId, parseAtlasReportType, parsePluginReportType, parsePluginSourceKey, pluginSourceHash, reportHash, sourceTargetHash } from './routes'

describe('routes', () => {
  it('builds the plugin source page hash', () => {
    expect(pluginSourceHash('a b')).toBe('#/plugins/datasources/a%20b')
  })

  const webapi = { id: 'abc', canViewReports: true, canViewDataQuality: true, hasWebApiSource: true }
  const noCdm = { id: 'abc', canViewReports: false, canViewDataQuality: true, hasWebApiSource: false }
  const locked = { id: 'abc', canViewReports: false, canViewDataQuality: false, hasWebApiSource: true }
  const dq = 'plugin:data-quality:dashboard'

  it('keeps the open Atlas3 report only when reports are available', () => {
    expect(sourceTargetHash(webapi, '#/datasources/old/person')).toBe('#/datasources/abc/person')
    expect(sourceTargetHash(webapi, '#/datasources/old/plugin:datasources:description')).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash(webapi, '#/plugins/datasources/old')).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash(locked, '#/datasources/old/person')).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash(locked, '#/datasources/old/dashboard')).toBe('#/plugins/datasources/abc')
  })

  it('shows data quality on the plugin page for a source without a WebAPI source', () => {
    expect(reportHash(noCdm, dq)).toBe(`#/plugins/datasources/abc/${dq}`)
    expect(reportHash(noCdm, 'person')).toBe('#/plugins/datasources/abc')
    expect(reportHash(webapi, dq)).toBe(`#/datasources/abc/${dq}`)
    expect(reportHash(locked, dq)).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash(noCdm, `#/datasources/old/${dq}`)).toBe(`#/plugins/datasources/abc/${dq}`)
    expect(sourceTargetHash(webapi, `#/plugins/datasources/old/${dq}`)).toBe(`#/datasources/abc/${dq}`)
  })

  it('parses the plugin report type', () => {
    expect(parsePluginReportType(`#/plugins/datasources/abc/${dq}`)).toBe(dq)
    expect(parsePluginSourceKey(`#/plugins/datasources/abc/${dq}`)).toBe('abc')
    expect(parsePluginReportType('#/plugins/datasources/abc')).toBeNull()
    expect(dataQualityItemId('plugin:data-quality:checks')).toBe('checks')
  })

  it('parses the plugin source key only from a source route', () => {
    expect(parsePluginSourceKey('#/plugins/datasources/a%20b')).toBe('a b')
    expect(parsePluginSourceKey('#/plugins/datasources/')).toBeNull()
    expect(parsePluginSourceKey('#/datasources/abc/dashboard')).toBeNull()
  })

  it('parses the Atlas3 report type', () => {
    expect(parseAtlasReportType('#/datasources/abc/person')).toBe('person')
    expect(parseAtlasReportType('#/datasources/abc')).toBeNull()
  })
})
