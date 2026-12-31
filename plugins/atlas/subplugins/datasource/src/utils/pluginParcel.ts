// Mounts the Atlas data-quality plugin as a parcel, the way Atlas3's parcelLoader does.
// Atlas3 doesn't expose that loader to plugins, so its URL, stylesheet id and props are mirrored here.

export const DATA_QUALITY_PLUGIN = 'data-quality'

interface SystemLike {
  import: (url: string) => Promise<unknown>
}

export interface ParcelHandle {
  mountPromise: Promise<unknown>
  update?: (props: Record<string, unknown>) => Promise<unknown>
  unmount: () => Promise<unknown>
  getStatus: () => string
}

export type MountParcel = (config: () => Promise<unknown>, props: Record<string, unknown>) => ParcelHandle

export interface DataQualityParcelInput {
  sourceKey: string
  itemId: string
  getToken: () => Promise<string>
}

/** A sibling plugin's public directory: one level up from ours, else Atlas's d2e path. */
export function pluginBaseUrl(pluginId: string, uiFilesUrl?: string, baseURI: string = document.baseURI): string {
  try {
    if (uiFilesUrl?.trim()) {
      const ours = new URL(uiFilesUrl.endsWith('/') ? uiFilesUrl : `${uiFilesUrl}/`, baseURI)
      return new URL(`../${pluginId}/`, ours).href
    }
  } catch {
    // fall through
  }
  return new URL(`/atlas/plugins/${pluginId}/`, baseURI).href
}

// Same id as Atlas3's parcelLoader, so the two never add the stylesheet twice.
// Its link has no load flag, so a link that already has a sheet counts as loaded.
export function injectPluginStyle(pluginId: string, href: string, timeoutMs = 5000): Promise<void> {
  const id = `plugin-style-${pluginId}`
  const existing = document.getElementById(id) as HTMLLinkElement | null
  if (existing && (existing.dataset.loaded === 'true' || existing.sheet)) return Promise.resolve()
  const link = existing ?? Object.assign(document.createElement('link'), { id, rel: 'stylesheet', href })
  return new Promise<void>(resolve => {
    // Resolve on error or timeout too: an unstyled report beats one that never mounts.
    const settle = () => {
      link.dataset.loaded = 'true'
      resolve()
    }
    link.addEventListener('load', settle, { once: true })
    link.addEventListener('error', settle, { once: true })
    setTimeout(settle, timeoutMs)
    if (!existing) document.head.appendChild(link)
  })
}

export function loadPlugin(baseUrl: string): () => Promise<unknown> {
  return () => {
    const system = (window as unknown as { System?: SystemLike }).System
    if (!system) return Promise.reject(new Error('SystemJS is only available inside Atlas3'))
    return system.import(`${baseUrl}index.system.js`)
  }
}

/** The parcel props Atlas3's datasource-sidebar outlet would send. */
export function dataQualityParcelProps(input: DataQualityParcelInput, domElement: HTMLElement): Record<string, unknown> {
  return {
    name: DATA_QUALITY_PLUGIN,
    appId: DATA_QUALITY_PLUGIN,
    domElement,
    getToken: input.getToken,
    locale: 'en',
    t: (key: string, fallback?: string) => fallback ?? key,
    hostContext: {
      surface: 'datasource-sidebar',
      itemId: input.itemId,
      locale: 'en',
      permissions: [],
      sourceKey: input.sourceKey,
    },
  }
}
