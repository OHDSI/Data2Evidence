import { createRequire } from 'node:module'
import path from 'path'

const require = createRequire(path.join(__dirname, 'vite.resolve-deps.ts'))

// @d2e/ui is bundled from source in plugins/atlas/libs, where node resolution
// would find the library's own vuetify (or none). Pin it to this plugin's copy so the
// bundle holds one Vuetify. Mirrors data-quality.
export const vuetifyDir = path.dirname(require.resolve('vuetify/package.json'))
export const d2eUiSrc = path.resolve(__dirname, '../../libs/d2e-ui/src')
