export const DESCRIPTION_REPORT = 'plugin:datasources:description'
const DATA_QUALITY_PREFIX = 'plugin:data-quality:'

export interface ReportTarget {
  id: string
  canViewReports: boolean
  canViewDataQuality: boolean
  hasWebApiSource: boolean
}

export function isDataQualityItem(report: string): boolean {
  return report.startsWith(DATA_QUALITY_PREFIX)
}

/** 'dashboard' / 'checks' from 'plugin:data-quality:<item>'. */
export function dataQualityItemId(report: string): string {
  return report.slice(DATA_QUALITY_PREFIX.length)
}

export function atlasSourceHash(sourceKey: string, reportType: string = DESCRIPTION_REPORT): string {
  return `#/datasources/${encodeURIComponent(sourceKey)}/${reportType}`
}

export function pluginSourceHash(sourceKey: string, report?: string | null): string {
  const base = `#/plugins/datasources/${encodeURIComponent(sourceKey)}`
  return report && report !== DESCRIPTION_REPORT ? `${base}/${report}` : base
}

export function isAtlasSourceHash(hash: string): boolean {
  return hash.startsWith('#/datasources/')
}

// Atlas3's report route only knows WebAPI sources, so data quality for any other
// source is shown on this plugin's own page.
export function reportHash(source: ReportTarget, report: string | null): string {
  if (!report || report === DESCRIPTION_REPORT) return pluginSourceHash(source.id)
  if (isDataQualityItem(report) && source.canViewDataQuality) {
    return source.hasWebApiSource ? atlasSourceHash(source.id, report) : pluginSourceHash(source.id, report)
  }
  return source.canViewReports ? atlasSourceHash(source.id, report) : pluginSourceHash(source.id)
}

/** Where picking `source` leads, keeping the open report when the source has it. */
export function sourceTargetHash(source: ReportTarget, currentHash: string): string {
  return reportHash(source, parseAtlasReportType(currentHash) ?? parsePluginReportType(currentHash))
}

export function parsePluginSourceKey(hash: string): string | null {
  const m = hash.match(/^#\/plugins\/datasources\/([^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

export function parsePluginReportType(hash: string): string | null {
  const m = hash.match(/^#\/plugins\/datasources\/[^/?#]+\/([^/?#]+)/)
  return m ? m[1] : null
}

export function parseAtlasReportType(hash: string): string | null {
  const m = hash.match(/^#\/datasources\/[^/?#]+\/([^/?#]+)/)
  return m ? m[1] : null
}
