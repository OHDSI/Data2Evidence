import { configurePhysioNet } from '@alp/idp/physionet.ts'
// Runs after trex listens ("afterListen" in plugins/functions/package.json):
// every step goes through trex's admin API, which is not reachable while trex
// is still running ordinary init functions.
import knex from 'knex'
import type { Knex } from 'knex'
import { configureEntra } from '@alp/idp/entra.ts'
import { resolveIdpMode } from '@alp/idp/mode.ts'
import { HttpFederationAdmin } from '@alp/idp/migration/federation-admin.ts'
import { runIdpMigration } from '@alp/idp/migration/run.ts'
import { ensureSeedAdmin, HttpSeedAccounts } from '@alp/idp/migration/seed-admin.ts'
import { env } from './src/env.ts'
import { KnexMigrationStore } from './src/store.ts'

const mode = resolveIdpMode(env.D2E_IDP_MODE)
const admin = new HttpFederationAdmin({
  federationUrl: env.TREX_FEDERATION_ADMIN_URL,
  rolesUrl: env.TREX_ROLES_ADMIN_URL,
  serviceRoleKey: env.SERVICE_ROLE_KEY
})

try {
  await configurePhysioNet(mode, env.PHYSIONET, Boolean(env.ENTRA.tenantId), admin)
  await configureEntra(mode, { ...env.ENTRA, autoProvision: env.AUTO_PROVISION_USERS }, admin)
} catch (error) {
  // Keep native admin access and the independent Logto migration available.
  console.error('[idp-migration] Direct provider configuration failed; check provider settings and restart:', error)
}

// The subject usermgmt holds for the seed account, matched the way its seed
// matches the row: by id, then by the email, then by the configured name. Opens
// its own short-lived pool, so a failure here costs only this lookup.
async function seedSubjectFromUsermgmt(email: string): Promise<string | undefined> {
  const { default: config } = await import('../alp-usermgmt-init/src/db/knexfile-admin.ts')
  const db = knex(config)
  try {
    for (const where of [{ id: env.INITIAL_USER_UUID }, { username: email }, { username: env.INITIAL_USER_NAME }]) {
      if (!Object.values(where)[0]) continue
      const row = await db('user').withSchema('usermgmt').where(where).first('idp_user_id')
      if (row?.idp_user_id) return row.idp_user_id
    }
    return undefined
  } finally {
    await db.destroy()
  }
}

// In federated mode the seed admin is a Logto user whose roles the migration
// below copies; only a trex install has to grant them here.
if (mode === 'trex' && env.TREX_AUTH_URL) {
  await ensureSeedAdmin(
    { seedUser: env.SEED_USER, userDomain: env.USER_DOMAIN, storedSubject: seedSubjectFromUsermgmt },
    new HttpSeedAccounts({ authUrl: env.TREX_AUTH_URL, serviceRoleKey: env.SERVICE_ROLE_KEY }),
    admin
  )
}

// Built and torn down inside the try/finally below, not at module scope:
// loading the sibling knexfile runs alp-usermgmt-init's own env module at
// import time, which can throw (e.g. JSON.parse on an env var this function
// doesn't set). A throw there must be caught like any other migration
// failure, not escape as an unhandled module-load error.
let k: Knex | undefined
let logtoK: Knex | undefined
try {
  const { default: config } = await import('../alp-usermgmt-init/src/db/knexfile-admin.ts')
  k = knex(config)
  // The Logto read needs Logto's own database role to get past the row-level
  // policy on logto.users (see KnexMigrationStore). That pool differs from the
  // admin one in nothing but the credentials, so it is built by resolving the
  // admin connection — host, port, database, TLS — and swapping those two in,
  // rather than restating the same resolution a second time.
  if (env.PG_LOGTO_USER && env.PG_LOGTO_PASSWORD) {
    const connection = await (config.connection as () => Promise<Record<string, unknown>>)()
    logtoK = knex({ ...config, connection: { ...connection, user: env.PG_LOGTO_USER, password: env.PG_LOGTO_PASSWORD } })
  }
  await runIdpMigration(
    {
      mode,
      logtoIssuer: env.LOGTO_ISSUER,
      clientId: env.LOGTO_UPSTREAM_CLIENT_ID,
      clientSecret: env.LOGTO_UPSTREAM_CLIENT_SECRET,
      publicOrigin: env.PUBLIC_ORIGIN,
      userDomain: env.USER_DOMAIN,
      seedAdmin: env.INITIAL_USER_NAME
        ? { username: env.INITIAL_USER_NAME, usermgmtId: env.INITIAL_USER_UUID || undefined }
        : undefined,
      autoProvision: env.AUTO_PROVISION_USERS
    },
    new KnexMigrationStore(k, logtoK),
    admin
  )
} catch (error) {
  // Never fatal: users already linked keep working, and the next boot retries.
  console.error('[idp-migration] failed; will retry on the next start:', error)
} finally {
  await k?.destroy()
  await logtoK?.destroy()
}
