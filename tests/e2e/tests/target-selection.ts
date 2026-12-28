import * as fs from 'fs'
import * as path from 'path'
import type { Target } from './target'

// HANA runs the same specs as Postgres except the ones in hana-selection.json:
// "excluded" lists the specs that cannot run on HANA, each with its reason.
const HANA_SELECTION_FILE = 'hana-selection.json'

function hanaExcludedSpecs(): string[] {
  const selection = JSON.parse(fs.readFileSync(path.join(__dirname, HANA_SELECTION_FILE), 'utf-8'))
  const unknownKeys = Object.keys(selection).filter((key) => key !== 'excluded')
  if (unknownKeys.length > 0) {
    throw new Error(`tests/${HANA_SELECTION_FILE}: unknown key(s) ${unknownKeys.join(', ')}; only "excluded" is allowed`)
  }
  const specs = Object.keys(selection.excluded ?? {})
  for (const spec of specs) {
    if (!fs.statSync(path.join(__dirname, spec), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`tests/${HANA_SELECTION_FILE} lists "${spec}", which matches no spec file`)
    }
  }
  return specs
}

/** testIgnore globs for the specs that do not run on the target. */
export function targetTestIgnore(target: Target): string[] {
  // Read on every target, so that a broken selection file also fails Postgres runs.
  const hanaSpecs = hanaExcludedSpecs()
  return target.name === 'hana' ? hanaSpecs.map((spec) => `**/${spec}`) : []
}
