import { h, createApp } from 'vue'
import singleSpaVue from 'single-spa-vue'
import { createVuetify, type ThemeDefinition } from 'vuetify'
import { buildD2eVuetifyOptions } from '@d2e/ui'
import '@d2e/ui/tokens.css'
import App from './App.vue'
import { setLocale } from './utils/text'

interface PluginProps {
  authContext?: {
    token?: string | null
    user?: { id: string; username: string; email?: string; permissions: string[] } | null
    hasPermission?: (permission: string) => boolean
  }
  getToken?: () => Promise<string>
  locale?: string
}

type HostVuetify = { theme?: { themes?: { value?: Record<string, ThemeDefinition> } } }

// Vuetify writes its theme into one shared <style>, so a second instance would
// replace Atlas's light/dark colours. Write ours to its own sheet and carry
// Atlas's light/dark over unchanged, adding only the d2e theme.
function buildVuetify() {
  const { theme } = buildD2eVuetifyOptions()
  const d2eThemes = theme ? theme.themes : undefined
  const host = (window as Window & { __atlasVuetify?: HostVuetify }).__atlasVuetify?.theme?.themes?.value
  return createVuetify({
    theme: {
      ...(theme || {}),
      stylesheetId: 'd2e-account-vuetify-theme',
      themes: {
        ...(host?.light && { light: host.light }),
        ...(host?.dark && { dark: host.dark }),
        ...d2eThemes,
      },
    },
  })
}

const vueLifecycles = singleSpaVue({
  createApp,
  appOptions: {
    render() {
      return h(App, {
        authContext: (this as PluginProps).authContext,
        getToken: (this as PluginProps).getToken,
      })
    },
  },
  handleInstance(app) {
    app.use(buildVuetify())
  },
})

type MountProps = PluginProps & { domElement?: HTMLElement | null; containerId?: string }

async function withDomElement(props: MountProps): Promise<MountProps> {
  if (props.domElement || !props.containerId) return props
  for (let i = 0; i < 100; i++) {
    const el = document.getElementById(props.containerId)
    if (el) return { ...props, domElement: el }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  console.warn(`[account] #${props.containerId} not found; mounting without it`)
  return props
}

// Atlas announces a language switch with this event rather than remounting plugins.
function onLocaleChanged(event: Event) {
  setLocale((event as CustomEvent<{ locale?: string }>).detail?.locale)
}

export const bootstrap = vueLifecycles.bootstrap
export const mount = async (props: MountProps) => {
  setLocale(props.locale ?? document.documentElement.lang)
  window.addEventListener('locale-changed', onLocaleChanged)
  return vueLifecycles.mount(await withDomElement(props))
}
export const unmount = async (props: MountProps) => {
  window.removeEventListener('locale-changed', onLocaleChanged)
  return vueLifecycles.unmount(props)
}
export const update = vueLifecycles.update
