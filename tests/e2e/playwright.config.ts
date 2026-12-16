import { defineConfig } from '@playwright/test'
import dotenv from 'dotenv'
import { MINUTE_1, MINUTE_3, SECOND_20, SECOND_30 } from './tests/const'

// Load an optional per-provider env file (E2E_ENV_FILE) first; dotenv won't override
// already-set vars, so the files below only fill in the rest.
if (process.env.E2E_ENV_FILE) {
  dotenv.config({ path: process.env.E2E_ENV_FILE, quiet: true })
}
dotenv.config({ quiet: true })
// Stack secrets (trex service-role key, Logto M2M) live in the repo-root env file, not tests/e2e.
dotenv.config({ path: '../../.env', quiet: true })
dotenv.config({ path: '../../.env.local', quiet: true })

// The HANA demo setup provisions "Demo dataset HANA" from CDMSYNPUF5PCT rather
// than the DuckDB demo dataset, so specs that assert on demo data, cohort
// counts or seed-patched screenshots cannot pass against it. Only specs that
// exercise the platform independently of the dataset run there; extend this
// list as further specs are made to pass on HANA.
const HANA_SPECS = [
  '00-login-page/logo.spec.ts',
  '02-users/**/*.spec.ts',
  '07-setup/admin_portal.spec.ts',
  '07-setup/metadata.spec.ts',
  '08-dataflow/**/*.spec.ts',
  '10-jobs/job-overview.spec.ts'
]

const isHana = process.env.E2E_DB_DIALECT === 'hana'
const singlePass = process.env.E2E_SINGLE_PASS === '1' // TEMP (PR 3920): e2e fast loop, REVERT before merge

export default defineConfig({
  testDir: 'tests',
  ...(isHana ? { testMatch: HANA_SPECS.map((spec) => `**/${spec}`) } : {}),
  testIgnore: process.env.SKIP_IDP_SPECS
    ? [
        '**/idp/logto-federated.spec.ts',
        '**/idp/physionet.spec.ts',
        '**/idp/entra-external-id.spec.ts',
        '**/idp/entra.spec.ts'
      ]
    : [],
  timeout: MINUTE_3, // 3 minutes per test
  expect: {
    timeout: SECOND_30 // 30 seconds for expect conditions
  },
  use: {
    baseURL: process.env.D2E_BASE_URL ?? 'https://localhost:443',
    actionTimeout: SECOND_20, // 20 seconds for each action
    navigationTimeout: MINUTE_1, // 1 minute for navigation
    browserName: 'chromium',
    headless: true,
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure', // Take screenshot of page if test fails
    video: 'retain-on-failure',
    trace: 'retain-on-failure'
  },
  // The comment this replaces said "retry failed tests once" and retried zero
  // times, in CI and locally both. Six specs carry their own
  // `test.describe.configure({ retries: N })` as a result -- each one working
  // around a global that was quietly off.
  //
  // It matters here because the stack retries are for is not the code under
  // test. trex recycles its edge workers constantly (30-41 `Shutdown` events
  // with reason `EarlyDrop` per run), and a request landing in that window gets
  // a 502 or a re-authorization mid-test. The suite runs with
  // `maxFailures: 1`, so one such moment aborts the whole shard: three
  // consecutive runs died on three DIFFERENT tests -- filtering-barchart,
  // pa-compare-cohorts, attribute-hybrid-search -- while every code-level
  // failure behind them had already been fixed.
  //
  // The worker timeout is `env!("SUPABASE_RESOURCE_LIMIT_TIMEOUT_MS")`, a Rust
  // compile-time macro inside trex-runtime, so nothing in this repository can
  // configure it. Retrying is the only lever here. A test that fails on all
  // three attempts is still a failure, and maxFailures still stops the run.
  retries: singlePass ? 0 : process.env.CI ? 2 : 0, // TEMP (PR 3920): e2e fast loop, REVERT before merge
  reporter: [
    ['list'], // You can combine multiple reporters
    ['playwright-ctrf-json-reporter', {}]
  ],
  workers: 1,
  maxFailures: singlePass ? 0 : process.env.CI ? 1 : 0 // 0 = no cap; run all tests even if some fail // TEMP (PR 3920): e2e fast loop, REVERT before merge
})
