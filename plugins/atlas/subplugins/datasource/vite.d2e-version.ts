import { existsSync, readFileSync } from 'node:fs'
import path from 'path'

// The root package.json is outside plugins/ui, so it is missing in the UI builder container.
const rootPkg = path.resolve(__dirname, '../../../../package.json')
const version: string =
  process.env.D2E_VERSION ??
  (existsSync(rootPkg) ? (JSON.parse(readFileSync(rootPkg, 'utf8')) as { version: string }).version : '')

export const d2eVersionDefine = {
  __D2E_VERSION__: JSON.stringify(version ? `v${version}` : ''),
}
