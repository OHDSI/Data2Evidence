import { describe, it, expect } from 'vitest'
import { parseAtlasReportType, parsePluginSourceKey, pluginSourceHash, sourceTargetHash } from './routes'

describe('routes', () => {
  it('builds the plugin source page hash', () => {
    expect(pluginSourceHash('a b')).toBe('#/plugins/datasources/a%20b')
  })

  it('keeps the open Atlas3 report only when reports are available', () => {
    expect(sourceTargetHash('abc', true, '#/datasources/old/person')).toBe('#/datasources/abc/person')
    expect(sourceTargetHash('abc', true, '#/datasources/old/plugin:datasources:description')).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash('abc', true, '#/plugins/datasources/old')).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash('abc', false, '#/datasources/old/person')).toBe('#/plugins/datasources/abc')
    expect(sourceTargetHash('abc', false, '#/datasources/old/dashboard')).toBe('#/plugins/datasources/abc')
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
