import dotenv from 'dotenv'

// Imported first by playwright.config.ts, so that modules that read process.env at load
// time (tests/target.ts) see the values from these files. Paths are relative to tests/e2e.
// Load an optional per-provider env file (E2E_ENV_FILE) first; dotenv won't override
// already-set vars, so the files below only fill in the rest.
if (process.env.E2E_ENV_FILE) {
  dotenv.config({ path: process.env.E2E_ENV_FILE, quiet: true })
}
dotenv.config({ quiet: true })
// Stack secrets (trex service-role key, Logto M2M) live in the repo-root env file, not tests/e2e.
dotenv.config({ path: '../../.env', quiet: true })
dotenv.config({ path: '../../.env.local', quiet: true })
