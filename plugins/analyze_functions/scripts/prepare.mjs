// tbuild runs in a standalone directory, so copy the shared source into the plugin.
import { cpSync, rmSync } from 'node:fs'
import { basename } from 'node:path'
const target = new URL('../_shared/', import.meta.url)
rmSync(target, { recursive: true, force: true })
cpSync(new URL('../../functions/_shared/', import.meta.url), target, {
  recursive: true,
  filter: path => !['node_modules', '.git', 'dist', '.env'].includes(basename(path))
})
