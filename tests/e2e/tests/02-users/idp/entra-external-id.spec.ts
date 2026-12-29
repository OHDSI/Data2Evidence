/**
 * IDP path: Microsoft Entra External ID (CIAM) — connector `entra-external-id-alp`.
 *
 * Sign-in + auto-provision, no group->role mapping. Asserts the base claim contract and that the
 * federated user was auto-provisioned into usermgmt — the behaviour Trex phase 3 (generic-OIDC
 * federation) must reproduce.
 *
 * Gated: needs a real CIAM tenant + test account (no self-hostable upstream), so it self-skips
 * unless its secrets are set. Runs as a nightly/manual job.
 *
 * Required env (see .env.e2e-idp.example): LOGTO__CONNECTOR_CONFIG (connectorId
 * entra-external-id-alp) + LOGTO__SOCIAL_SIGNIN_TARGETS applied to the stack, and
 * E2E_ENTRA_EXTID_USERNAME / E2E_ENTRA_EXTID_PASSWORD — a CIAM test account.
 */
import { expect, test } from '../../fixtures'
import type { APIRequestContext } from '@playwright/test'
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  USERMGMT,
  assertClaimContract,
  assertLinkedBySub,
  authHeaders,
  expectContainsAll,
  loginViaConnector,
  loginViaUI,
  missingEnv,
  readAccessToken,
  refreshPortalToken,
  resetLogtoConnectorUser,
  resetSession,
  rolesFromToken,
  skipReason,
  syncWebapiRoles,
  webapiUserId
} from './_helpers'

const REQUIRED_ENV = ['E2E_ENTRA_EXTID_USERNAME', 'E2E_ENTRA_EXTID_PASSWORD']

test('idp:entra-external-id', async ({ page, baseURL }) => {
  test.skip(missingEnv(REQUIRED_ENV).length > 0, skipReason(REQUIRED_ENV))

  const direct = process.env.E2E_ENTRA_EXTID_DIRECT === 'true'
  const api: APIRequestContext = page.request
  const base = baseURL ?? 'https://localhost:443'
  const creds = {
    username: process.env.E2E_ENTRA_EXTID_USERNAME as string,
    password: process.env.E2E_ENTRA_EXTID_PASSWORD as string
  }

  // Sign in once — trex auto-provisions the first-time connector user and issues tokens directly
  // (resolve-user provisions on first sign-in; no pre-link).
  const connector = {
    target: direct ? 'entra_external' : 'entra-external-id-alp',
    // Matches the connector metadata name.en "Microsoft Entra External ID".
    connectorName: /Entra External ID/i,
    creds
  }
  if (!direct) await resetLogtoConnectorUser(api, base, { target: 'entra-external-id-alp' })
  await loginViaConnector(page, connector)
  const userToken = await readAccessToken(page)

  // Base claim contract (no group-derived roles for CIAM).
  const claims = assertClaimContract(userToken)
  if (direct) {
    expect(claims.idp_provider).toBe('entra_external')
    expect(claims.idp_groups).toEqual([])
  }
  // Mask the email so diagnostics don't leak PII.
  const email = String(claims.email ?? '').toLowerCase()
  const maskedEmail = email ? email.replace(/(.).*(@.*)/, '$1***$2') : '(none)'
  const sub = String(claims.sub)
  console.log(`[assert] iss=${claims.iss} sub=${sub} email=${maskedEmail}`)

  const sync = await api.post(`${base}${USERMGMT}/user-group/list`, {
    headers: authHeaders(userToken, base),
    data: { userId: sub, sync: true }
  })

  expect(sync.ok()).toBeTruthy()
  const expectedRole = process.env.E2E_ENTRA_EXTID_EXPECTED_ROLE
  let downstreamToken = userToken
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (!expectedRole || rolesFromToken(downstreamToken).includes(expectedRole)) break
    console.log(`[assert] attempt ${attempt}: token carries no roles yet, forcing a fresh token`)
    downstreamToken = await refreshPortalToken(page)
  }

  if (expectedRole) {
    const tokenRoles = rolesFromToken(downstreamToken)
    console.log(`[assert] token roles: ${JSON.stringify(tokenRoles)}`)
    await expectContainsAll(tokenRoles, [expectedRole], 'auto-granted researcher roles')
  }

  await syncWebapiRoles(api, base, downstreamToken)
  const webApiId = await webapiUserId(api, base, downstreamToken)
  console.log(`[assert] WebAPI accepted the token; user id ${webApiId}`)

  // Identity linkage — the usermgmt row must be bound to the token subject by idp_user_id, not
  // merely share an email. Read as admin (the user's own token can't list users); poll, since
  // provisioning happened on this login.
  await resetSession(page)
  await loginViaUI(page, ADMIN_USERNAME, ADMIN_PASSWORD, direct ? 'native' : 'logto')
  const adminHeaders = authHeaders(await readAccessToken(page), base)

  const linked = await assertLinkedBySub(api, base, adminHeaders, sub, { poll: true, label: maskedEmail })
  console.log(`[assert] CIAM user ${maskedEmail} linked to idp sub (idpUserId === sub), user ${linked.id}`)
})
