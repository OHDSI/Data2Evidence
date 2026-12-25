export const ATLAS_DATA_SOURCES_HASH = '#/plugins/datasources/'

export const browseDataSources = (): void => {
  window.location.hash = ATLAS_DATA_SOURCES_HASH
}
