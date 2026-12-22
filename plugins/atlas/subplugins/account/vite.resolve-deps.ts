import { createRequire } from 'node:module'
import path from 'path'

const require = createRequire(path.join(__dirname, 'vite.resolve-deps.ts'))

// @d2e/ui is bundled from source in plugins/ui/libs, where node resolution would
// find plugins/ui's vuetify (or none). Pin it to this plugin's copy so the
// bundle holds one Vuetify. Mirrors data-quality.
export const vuetifyDir = path.dirname(require.resolve('vuetify/package.json'))
export const d2eUiSrc = path.resolve(__dirname, '../../../ui/libs/d2e-ui/src')
