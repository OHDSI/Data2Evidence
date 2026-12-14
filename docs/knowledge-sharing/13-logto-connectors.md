# Logto connectors (Entra ID, Entra External ID, PhysioNet)

> Time in session: 14 minutes

How users sign in to D2E with an outside account, and what happens to their roles after that.

## 1. What it is

A connector is a plugin inside Logto that sends the user to an outside identity provider and handles the answer. D2E has three:

| Connector | Type id | Upstream | Roles |
|---|---|---|---|
| Entra ID | `azuread-alp` | an organisation's Microsoft tenant | Entra groups become Logto roles |
| Entra External ID | `entra-external-id-alp` | `<subdomain>.ciamlogin.com` (external sign-ups) | none, set in D2E |
| PhysioNet | `physionet-oidc` | PhysioNet's OAuth server | none in federated mode, set in D2E |

Connectors only run when `D2E_IDP_MODE=logto-federated`. The default is `trex`: trex signs users in with its own passwords and Logto does not start (`profiles: [logto]` in `docker-compose.yml`).

In federated mode trex is still the identity provider and issues every token. Logto is one upstream sign-in option behind trex. D2E never sees the Entra or PhysioNet token, only the trex token.

## 2. How it works end to end

```mermaid
sequenceDiagram
  participant B as Browser
  participant T as trex
  participant L as Logto
  participant C as Connector (in Logto)
  participant U as Upstream (Entra / PhysioNet)
  participant M as usermgmt
  B->>T: sign in
  T->>L: OIDC authorize (provider "logto")
  L->>C: user clicks a connector button
  C->>U: authorize
  U-->>C: /callback/<connector id>
  C-->>L: profile (Entra ID also syncs Logto roles)
  L-->>T: /trex/auth/v1/callback with code
  T-->>B: trex token with idp_groups = Logto roles
  B->>M: portal login sync
  M->>M: create user, grant or revoke roles
```

1. trex registers Logto as provider `logto` with scopes `openid profile email roles` and reads groups from the `roles` claim (`plugins/functions/_shared/idp/migration/run.ts`).
2. Logto shows one button per connector listed in `LOGTO__SOCIAL_SIGNIN_TARGETS`.
3. The connector does the upstream sign-in. The Entra ID connector also calls Microsoft Graph `/me/memberOf` and adds or removes Logto roles from `LOGTO_ROLES_AZ_GROUPS_MAPPING`.
4. Logto sends a code to trex. trex issues its own token. Logto roles arrive as `idp_groups`, with `idp_provider` set to `logto` for every connector.
5. At the portal login sync, usermgmt maps `idp_groups` to D2E roles with `IDP__GROUP_ROLE_MAPPING`, and creates the user if `IDP__AUTO_PROVISION_USERS=true`. How roles work after that is in [12-user-management-and-roles.md](12-user-management-and-roles.md).

## 3. Demo steps

About 4 minutes.

1. Open `.env.entra-external-id.example`. Point at `LOGTO__CONNECTOR_CONFIG` (connector id and credentials) and `LOGTO__SOCIAL_SIGNIN_TARGETS` (which button shows).
2. Show `npm run start:entra-external-id` in the root `package.json`. Say: it joins `.env.local` and the overlay into one env file and starts the stack.
3. Open the portal. trex sends you to Logto, Logto shows the Entra External ID button. Sign in.
4. Open the Users page as an admin. The new user is there, with Researcher on the data sources in `AUTO_GRANT_RESEARCHER_BY_DATASET_CODES`.
5. Open `.env.entra.example` and show the two mappings: Entra group to Logto role, then Logto role to D2E role.

## 4. Code map

**Connectors and Logto setup**

| Path | What it does |
|---|---|
| `services/alp-logto/connector-alp-azuread/src/index.ts` | Entra ID: sign in, Graph profile and groups, creates and links the Logto user, syncs Logto roles. |
| `services/alp-logto/connector-alp-entra-external-id/src/index.ts` | Entra External ID: profile from id token claims, `provisionLogtoUserIfMissing`. |
| `services/alp-logto/connector-physionet-oidc/` | PhysioNet: fork of Logto's OIDC connector that keeps PhysioNet's tokens. |
| `services/alp-logto/post-init/src/main.ts` | One-shot container. Creates or updates connectors, sets sign-in buttons and sign-in mode. |
| `services/alp-logto/to-replace/core/src/libraries/jwt-customizer.ts` | Patched Logto core that puts the PhysioNet token in Logto's token. |
| `services/alp-logto/Dockerfile` | Pins the Logto image that has the connectors built in. |

**Federation and roles**

| Path | What it does |
|---|---|
| `docker-compose-logto-federation.yml` | Turns Logto on and sets trex up as its OIDC client. Added by the CLI in federated mode. |
| `docs/logto-federation-upgrade.md` | How federated mode is meant to behave. |
| `plugins/functions/_shared/idp/migration/run.ts` | Registers Logto as provider `logto` in trex. |
| `plugins/functions/alp-usermgmt/src/middlewares/grant-roles-by-scopes.ts` | Login sync: creates the user, maps `idp_groups`, auto-grant. |
| `plugins/functions/alp-usermgmt/src/services/EntitlementsSyncService.ts` | Asks PhysioNet which data sources a user may use. |
| `plugins/functions/alp-usermgmt/src/services/AutoProvisionService.ts` | Creates PhysioNet users at first sign-in. |

**Config and tests**

| Path | What it does |
|---|---|
| `.env.entra.example`, `.env.entra-external-id.example`, `.env.physionet.example` | Overlay templates, one per connector. |
| `tests/e2e/tests/02-users/idp/` | One spec per provider, shared helpers in `_helpers.ts`. |
| `.github/workflows/test-e2e-idp.yml` | CI matrix: Logto without connector, PhysioNet mock, Entra External ID. |

## 5. Where the data is stored

- Connector config: Logto's database, written by post-init from `LOGTO__CONNECTOR_CONFIG` at every start.
- Logto users and Logto roles: Logto's database. Entra ID roles are rewritten there at each sign-in.
- Upstream tokens: an in-memory map in the Logto process (`tokenMap`). They are lost on restart.
- D2E users and roles: usermgmt tables. See [12-user-management-and-roles.md](12-user-management-and-roles.md).

## 6. Run and debug locally

1. Copy an example, for example `.env.entra.example` to `.env.entra`, and fill in app id, secret and tenant.
2. Make sure `.env.local` has `D2E_IDP_MODE=logto-federated`. None of the overlays set it.
3. Run `npm run start:entra`, `npm run start:entra-external-id` or `npm run start:physionet`.
4. Register `https://<host>/callback/<connector id>` on the upstream app. The id is the instance id from the config (`y9nq6f91yeg19kwt1x6xz`, `9mf50ajua2ye7pydd2nxk`, `physionet`), not the type.

Useful checks:

- Logto log for Entra ID: `User groups from Graph API: [...]` when the group call works, `Error fetching user groups from Graph API` when it fails.
- usermgmt log: `Mapped idp_groups for user ...` shows which D2E roles came from groups.
- e2e, in `tests/e2e`: `npm run test:idp:logto`, `test:idp:physionet`, `test:idp:entra-external-id`, `test:idp:entra` (headed, manual sign-in).
- `Untrusted OIDC discovery URL` from trex: the Logto origin is not in `BETTER_AUTH_TRUSTED_ORIGINS` (`docker-compose-logto-federation.yml`).

## 7. Traps for new developers

- **`LOGTO__ENABLE_REGISTRATION` is only needed for PhysioNet.** The two Entra connectors create and link the Logto user themselves. `.env.entra.example` and `.env.entra-external-id.example` still set it. It is not needed there and is safe to remove. Proof: `addUser` in `connector-alp-azuread/src/index.ts`, `provisionLogtoUserIfMissing` in `connector-alp-entra-external-id/src/index.ts`, `signInMode` in `post-init/src/main.ts`.
- **PhysioNet users do not get Researcher by themselves in federated mode.** trex issues the token, so `physionet_access_token` is missing and the entitlements sync skips quietly. Auto-grant also skips data sources PhysioNet manages. An admin must grant Researcher on the Users page. Proof: `[Entitlements] no PhysioNet token` in `EntitlementsSyncService.ts`, `getManagedDatasetCodes` in `grant-roles-by-scopes.ts`.
- **A failed Graph call removes Entra roles.** `getUserGroups` returns `[]` on any error, and the role sync then removes every mapped role. Proof: "Fail silently" in `connector-alp-azuread/src/index.ts`.
- **The default group mapping belongs to one tenant.** `LOGTO_ROLES_AZ_GROUPS_MAPPING` in `docker-compose.yml` has real group ids. Always override it. Proof: `alp-logto` env in `docker-compose.yml`.
- **Connector code lives in the image.** Changing connector source needs a new Logto image, not a restart. Env changes only need a restart, because post-init applies them. Proof: `services/alp-logto/Dockerfile`, `services/alp-logto/README`.
- **First sign-in of a new connector user can be refused.** trex refuses a user it cannot match by email (`upstream_email_unusable`). The e2e works around it by pre-linking users. Proof: `_helpers.ts` in `tests/e2e/tests/02-users/idp/`.
- **Old docs.** `services/alp-logto/physionet-idp-setup.md` describes Logto issuing the D2E token. That changed when trex became the identity provider.

## 8. Good first tasks

Suggestions only. These are not existing tickets.

1. Remove `LOGTO__ENABLE_REGISTRATION` from `.env.entra.example` and `.env.entra-external-id.example`.
2. In the Entra ID connector, skip the role sync when the Graph call fails, instead of removing all mapped roles.
3. Add unit tests for the two Entra connectors. Today they only check that the connector starts.
4. Update `physionet-idp-setup.md` for federated mode, and say that an admin grants Researcher.
