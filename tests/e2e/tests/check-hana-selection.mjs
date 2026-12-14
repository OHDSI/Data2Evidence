// Checks that the HANA test list equals the Postgres test list minus the specs in
// hana-selection.json. Usage, from the e2e root: node tests/check-hana-selection.mjs
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const testsDir = dirname(fileURLToPath(import.meta.url))
const e2eRoot = dirname(testsDir)

// A list entry looks like "  02-users/add-delete-user.spec.ts:7:5 › add-delete-user".
const ENTRY = /^\s+(?:\[[^\]]+\] › )?(\S+?):\d+:\d+ › (.+)$/

function listTests(dialect) {
  const env = { ...process.env }
  // Set the dialect explicitly so that a local .env file cannot change it.
  env.E2E_DB_DIALECT = dialect
  const result = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=list'], {
    cwd: e2eRoot,
    env,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024
  })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  if (result.error || result.status !== 0) {
    console.error(`playwright --list failed for ${dialect} (exit ${result.status}):`)
    console.error(result.error ? String(result.error) : output)
    process.exit(1)
  }
  const entries = new Map()
  for (const line of output.split('\n')) {
    const match = ENTRY.exec(line)
    if (match) entries.set(`${match[1]} › ${match[2]}`, match[1])
  }
  if (entries.size === 0) {
    console.error(`playwright --list for ${dialect} listed no tests:`)
    console.error(output)
    process.exit(1)
  }
  return entries
}

const selection = JSON.parse(readFileSync(join(testsDir, 'hana-selection.json'), 'utf-8'))
const pendingKeys = Object.keys(selection.pending ?? {})
const excludedKeys = Object.keys(selection.excluded ?? {})
const keys = new Set([...pendingKeys, ...excludedKeys])

const postgres = listTests('postgres')
const hana = listTests('hana')
const postgresFiles = new Set(postgres.values())
const hanaFiles = new Set(hana.values())

const problems = []
for (const [entry] of hana) {
  if (!postgres.has(entry)) problems.push(`HANA lists a test that Postgres does not: ${entry}`)
}
for (const [entry, file] of postgres) {
  if (!hana.has(entry) && !keys.has(file)) {
    problems.push(`HANA does not run a test and hana-selection.json does not list its spec: ${entry}`)
  }
}
for (const key of keys) {
  if (!postgresFiles.has(key)) {
    problems.push(`hana-selection.json lists a spec that Postgres does not run: ${key}`)
  } else if (hanaFiles.has(key)) {
    problems.push(`hana-selection.json lists a spec that HANA still runs: ${key}`)
  }
}

console.log(`Postgres: ${postgres.size} tests in ${postgresFiles.size} spec files`)
console.log(`HANA:     ${hana.size} tests in ${hanaFiles.size} spec files`)
console.log(`hana-selection.json: ${pendingKeys.length} pending, ${excludedKeys.length} excluded`)

if (problems.length > 0) {
  console.error(`\nHANA spec selection check failed (${problems.length} problems):`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log('HANA spec selection check passed.')
