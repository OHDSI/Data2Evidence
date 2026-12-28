// tbuild runs in a standalone directory. Stage the same runtime source for
// both eszips, keeping all relative imports inside the plugin package.
import { cpSync, rmSync } from 'node:fs'
import { basename } from 'node:path'
const target = new URL('../_shared/', import.meta.url)
rmSync(target, { recursive: true, force: true })
cpSync(new URL('../../../plugins/functions/_shared/', import.meta.url), target, {
  recursive: true,
  filter: path => !['node_modules', '.git', 'dist', '.env'].includes(basename(path))
})
