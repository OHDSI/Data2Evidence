/**
 * IDP path: Microsoft Entra ID / Azure AD — connector `azuread-alp`.
 *
 * Distinguishing behaviour: after the upstream token exchange the connector calls MS Graph
 * (/me/memberOf) and maps the user's Azure groups to Logto roles via LOGTO_ROLES_AZ_GROUPS_MAPPING.
 * E2E_ENTRA_DIRECT=true instead exercises the Trex button and the signed groups or roles claim.
 *
 * Gated: needs a real Azure AD tenant + an MFA-exempt test account in the mapped group
 * (no self-hostable upstream), so it self-skips unless its E2E_* secrets are set.
 *
 * Required env (see .env.entra.example):
 *   Stack: npm run start:entra  (azuread-alp connector + LOGTO_ROLES_AZ_GROUPS_MAPPING)
 *   E2E_ENTRA_USERNAME / E2E_ENTRA_PASSWORD — an Azure AD account in the mapped group.
 *   E2E_ENTRA_EXPECTED_ROLE — the Logto role that account's group maps to (e.g. role.researcher.demo).
 */
import { expect, test } from '../../fixtures'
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

const REQUIRED_ENV = ['E2E_ENTRA_USERNAME', 'E2E_ENTRA_PASSWORD', 'E2E_ENTRA_EXPECTED_ROLE']

test('idp:entra', async ({ page, baseURL }) => {
  test.skip(missingEnv(REQUIRED_ENV).length > 0, skipReason(REQUIRED_ENV))

  const direct = process.env.E2E_ENTRA_DIRECT === 'true'
  if (direct) expect(process.env.E2E_ENTRA_EXPECTED_GROUP).toBeTruthy()
  const api = page.request
  const base = baseURL ?? 'https://localhost:41100'
  const creds = {
    username: process.env.E2E_ENTRA_USERNAME as string,
    password: process.env.E2E_ENTRA_PASSWORD as string
  }
  const expectedRole = process.env.E2E_ENTRA_EXPECTED_ROLE as string

  // Sign in once — trex auto-provisions the first-time connector user and issues tokens directly
  // (resolve-user provisions on first sign-in; no pre-link). Interactive MFA is done once here.
  const connector = {
    target: direct ? 'entra' : 'azuread-alp',
    // Connector metadata name.en is "Data2Evidence".
    connectorName: direct ? /sign in with Microsoft Entra ID/i : /Data2Evidence|Azure|Entra|Microsoft/i,
    creds
  }
  if (!direct) await resetLogtoConnectorUser(api, base, { target: 'azuread-alp' })
  await loginViaConnector(page, connector)
  const userToken = await readAccessToken(page)

  // Base claim contract; group-derived roles are asserted after the sync below.
  const claims = assertClaimContract(userToken)
  if (direct) {
    expect(claims.idp_provider).toBe('entra')
    expect(claims.idp_groups).toContain(process.env.E2E_ENTRA_EXPECTED_GROUP)
  }
  const sub = String(claims.sub)
  console.log(`[assert] iss=${claims.iss} sub=${sub}`)

  // D2E maps idp_groups during sync. A fresh token then carries the assigned role.
  const sync = await api.post(`${base}${USERMGMT}/user-group/list`, {
    headers: authHeaders(userToken, base),
    data: { userId: sub, sync: true }
  })

  expect(sync.ok()).toBeTruthy()
  let downstreamToken = userToken
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (rolesFromToken(downstreamToken).includes(expectedRole)) break
    console.log(`[assert] attempt ${attempt}: expected role not in token yet, forcing a fresh token`)
    downstreamToken = await refreshPortalToken(page)
  }
  const tokenRoles = rolesFromToken(downstreamToken)
  console.log(`[assert] token roles: ${JSON.stringify(tokenRoles)}`)
  await expectContainsAll(tokenRoles, [expectedRole], 'Entra group-derived roles')

  // Prove WebAPI accepts the token downstream.
  await syncWebapiRoles(api, base, downstreamToken)
  const webApiId = await webapiUserId(api, base, downstreamToken)
  console.log(`[assert] WebAPI accepted the token; user id ${webApiId}`)

  // Identity linkage: usermgmt row must be bound to the token subject by idp_user_id.
  // Read as admin (the user's own token can't list users); poll for the first-login row.
  await resetSession(page)
  if (direct) {
    await page.locator('input[name="identifier"]').fill(ADMIN_USERNAME)
    await page.locator('input[name="password"]').fill(ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  } else {
    await loginViaUI(page, ADMIN_USERNAME, ADMIN_PASSWORD)
  }
  const adminHeaders = authHeaders(await readAccessToken(page), base)

  const linked = await assertLinkedBySub(api, base, adminHeaders, sub, { poll: true })
  console.log(`[assert] Entra user linked to idp sub (idpUserId === sub), user ${linked.id}`)
})
