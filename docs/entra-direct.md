# Direct Microsoft Entra ID sign-in

Use this option for a single Microsoft Entra workforce tenant on a D2E
installation with `D2E_IDP_MODE=trex`. Trex uses Better Auth to sign users in
and issues the D2E tokens. The native administrator login remains available.
The existing `npm run start:entra` command continues to use Logto.

## Configure the Entra application

1. Register a single-tenant application with a **Web** redirect URI of
   `https://<public-host>[:port]/trex/auth/v1/callback`. Use the public D2E
   origin including a non-default port, for example
   `https://localhost:41100/trex/auth/v1/callback`.
2. Create a client secret. Record its value, the Directory (tenant) ID and the
   Application (client) ID. Restrict enterprise application sign-in to assigned
   users or groups if only a subset of the tenant should have D2E accounts.
3. In **Token configuration**, add a groups claim to the ID token using group
   object IDs. Prefer groups assigned to the application to avoid overage.
   Alternatively, define and assign application roles and use `roles` below.
4. Use the standard `openid profile` scopes. Leave the optional email claim
   off the ID token. Trex uses the provider and subject to identify the user
   and generates a local address. An unverified email asserted by the upstream
   can cause Trex to refuse a first sign-in. Never use email as proof of
   ownership of an existing D2E account.

## Configure D2E

For local development, initialize D2E as usual, copy
[`.env.entra-direct.example`](../.env.entra-direct.example) to
`.env.entra-direct`, fill in the values, then run `npm run start:entra-direct`.
The command combines it with `.env.local`. Protect both files and the generated
`.env.local.entra-direct` as secrets. For a CLI deployment put the same settings
in the installation's env file and restart the stack.

Setting `ENTRA__DIRECT_TENANT_ID` enables the provider. Supply the matching
`ENTRA__DIRECT_CLIENT_ID` and `ENTRA__DIRECT_CLIENT_SECRET`. Keep
`IDP__AUTO_PROVISION_USERS=true` for first sign-in and role synchronization.
Only enable this for a tenant whose users you intend to provision.

For group IDs, copy the role-to-GUID entries of an existing
`LOGTO_ROLES_AZ_GROUPS_MAPPING` under the `entra` key. Replace the examples
with actual group object IDs and dataset token codes.

```dotenv
ENTRA__DIRECT_GROUPS_CLAIM=groups
IDP__GROUP_ROLE_MAPPING='{"entra":{"role.researcher.demo":"<group-guid>","role.dashboardviewer":"<viewer-group-guid>"}}'
```

For app roles, use the exact role value assigned by Entra.

```dotenv
ENTRA__DIRECT_GROUPS_CLAIM=roles
IDP__GROUP_ROLE_MAPPING='{"entra":{"role.researcher.demo":"Demo.Researcher"}}'
```

Only explicitly mapped values grant D2E roles. D2E can also map
`role.systemadmin` and `role.useradmin`. On a new upstream login and role
sync, a mapped role is revoked if the corresponding membership is absent.
An overage token without a groups array supplies no groups. This path does
not follow Graph membership links. Use application roles or limit the groups
in the token if overage occurs.

## Verify and roll back

- Confirm that `/trex/auth/v1/settings` returns `external.entra=true`. Choose
  **Sign in with Microsoft Entra ID** and verify access to the mapped dataset.
  Remove the assignment, sign out and sign back in to check revocation.
- For the Playwright check, copy `tests/e2e/.env.entra.example` to
  `tests/e2e/.env.entra` and set the test account, expected role,
  `E2E_ENTRA_DIRECT=true` and `E2E_ENTRA_EXPECTED_GROUP` to the expected
  group ID or app role value. Run `npm run test:idp:entra` in `tests/e2e`.
  The test checks the provider, membership, role, WebAPI access and D2E user link.
- To roll back, restart with the original env file. This stops new direct
  sign-ins and retains existing accounts. Revoke active sessions separately
  if access must end immediately.

## Existing Logto users

Keep [Logto federation](logto-federation-upgrade.md) enabled until you have
verified an account migration on a copy of the installation. The two paths
use different upstream subjects. A role mapping transfers policy only.
An administrator must explicitly link each verified Entra subject to the
existing Trex user before switching if users must retain their D2E identities,
studies and saved work. Direct mode does not migrate or merge those accounts.
