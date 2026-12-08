export const ATLAS_DATA_SOURCES_HASH = '#/plugins/datasources/'

export const dataSourcesPath = (pathname: string): string => {
  const portalIndex = pathname.indexOf('/portal')
  const prefix = portalIndex >= 0 ? pathname.substring(0, portalIndex) : ''
  return `${prefix}/portal/researcher/overview`
}

export const browseDataSources = (): void => {
  if (import.meta.env.VITE_ATLAS_HOSTED === 'true') {
    window.location.hash = ATLAS_DATA_SOURCES_HASH
    return
  }
  window.history.pushState(null, '', dataSourcesPath(window.location.pathname))
  window.dispatchEvent(new PopStateEvent('popstate'))
}
