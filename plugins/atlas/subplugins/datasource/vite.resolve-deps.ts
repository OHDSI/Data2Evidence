import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import path from 'path'

const require = createRequire(path.join(__dirname, 'vite.resolve-deps.ts'))

/**
 * Resolve a package's directory wherever it actually installed.
 *
 * vuetify installs in this folder (`npm install --legacy-peer-deps`). The
 * @d2e/ui components are bundled from source (see the vite alias) and import
 * `vuetify/components` with a bare specifier; resolving that from libs/d2e-ui
 * finds the library's own copy unless we point it at this app's copy. Mirrors
 * vue-mri-ui-lib.
 */
function packageDir(name: string): string {
  try {
    return path.dirname(require.resolve(`${name}/package.json`))
  } catch {
    const appLocal = path.resolve(__dirname, 'node_modules', name)
    if (existsSync(appLocal)) return appLocal
    throw new Error(
      `vite.resolve-deps: cannot resolve "${name}" from ${__dirname}. ` +
        'Run npm install --legacy-peer-deps in this folder first.',
    )
  }
}

export const vuetifyDir = packageDir('vuetify')
