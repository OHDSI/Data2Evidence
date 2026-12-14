# User management and WebAPI roles

> Time in session: 16 minutes

Where a user and their roles are stored, how trex uses a role to allow or block an API call, and how the same role reaches Atlas through OHDSI WebAPI.

## 1. What it is

User management is the `usermgmt` backend function, served at `/usermgmt/api`. It owns users, roles and data source access requests. The Users page in the admin portal is its main screen (see [10-admin-portal.md](10-admin-portal.md)).

The roles, in plain words:

- **Admin** (system admin): runs the platform. Skips every route scope check.
- **User Admin**: adds users and changes their roles.
- **Viewer**: the base role. Every new user gets it. Browses data sources.
- **Researcher**: works with one data source. One user can be Researcher on many data sources.
- **Job Runner**, **Dashboard Viewer**, **View Study Results**, **ETL Mapping Contributor**: smaller platform roles for one feature each.

There is no "data steward" role in the code.

### Source of truth

A role lives in four places. Only one is the truth. The others are copies, and most "has the role but cannot see it" bugs come from a copy being out of step.

| Place | What it is | Who writes it |
|---|---|---|
| `usermgmt` Postgres schema | **The truth** in docker-compose setups | The Users page, access request approval, and the login sync |
| Identity provider (trex) | Copy of the role names | `usermgmt`, after every grant or removal |
| Access token, `roles` claim | Snapshot of the identity provider copy, taken at sign-in or refresh | trex |
| WebAPI `sec_user_role` | Copy in WebAPI's terms | WebAPI itself, from the token, on each `/WebAPI` call. No D2E code writes it |

So a change always goes **Postgres -> identity provider -> token -> WebAPI**. A copy further right can only be as new as the one before it.

Two settings choose the store. `IDP__ROLE_STORE` is where names are pushed, and `USER_MGMT__ROLE_SOURCE` is where they are read. docker-compose uses `trex` for both, so reads come from Postgres. The Helm chart sets both to `logto`, so there Logto is the store and `usermgmt` reads roles from Logto.

Some roles are owned by an outside system. When `IDP__AUTO_PROVISION_USERS=true`, the login sync rewrites them in Postgres at every portal login, so a change made on the Users page lasts only until the user signs in again:

- **Roles in `IDP__GROUP_ROLE_MAPPING`** for the user's provider (for example Entra groups). Only the upstream groups count. A user who leaves the group loses the role at the next login.
- **Researcher on a data source PhysioNet manages.** PhysioNet's entitlements decide it. The login sync leaves these data sources alone. See [13-logto-connectors.md](13-logto-connectors.md).
- **Researcher on the data sources in `AUTO_GRANT_RESEARCHER_BY_DATASET_CODES`.** Granted to everyone at login.

Proof: `grant-roles-by-scopes.ts` (`groupGovernedRoles`, `getManagedDatasetCodes`, `getAutoGrantDatasetCodes`); `USER_MGMT__ROLE_SOURCE` and `IDP__ROLE_STORE` in `docker-compose.yml` and `charts/d2e-services/templates/d2e-deployment.yaml`.

## 2. How it works end to end

```mermaid
sequenceDiagram
  participant A as User Admin (portal)
  participant U as usermgmt
  participant T as trex
  participant W as WebAPI
  A->>U: grant Researcher on data source S
  U->>U: insert membership, stamp authz_changed_at
  U->>T: push role names (role.researcher.<code>, cohort reader, ...)
  Note over T: next token carries them in the roles claim
  A->>T: any D2E API call
  T->>T: roles -> scopes -> first matching path rule
  A->>T: any /WebAPI call (Atlas)
  T->>W: openidDirect with the token, then forward
  W->>W: map claim names, rewrite sec_user_role
```

1. A grant is a row in `user_group` that links the user to a group. A group is one role in one scope (the platform, or one data source).
2. `usermgmt` pushes the role names to the identity provider. The next token lists them in `roles`.
3. On every D2E API call, trex collects the caller's roles (token plus `usermgmt` groups), turns each role into scopes, finds the first path rule that matches the URL and method, and allows the call only if the caller holds every scope of that rule. No matching rule means 403.
4. A token issued before the user's roles changed is refused by `usermgmt` with 401 and `X-Token-Stale: 1`. The portal refreshes the token and retries. This is how a role change reaches a user who is already signed in.
5. On every `/WebAPI` call, trex first calls WebAPI's `openidDirect` with the user's token. WebAPI looks up each claim name in `sec_external_role_map`, ignores names it does not know, and rewrites the user's roles. So every Atlas call resyncs.
6. At portal login the portal also calls `POST /usermgmt/api/me/sync-webapi-roles`, so WebAPI is in step right away. Errors are ignored.

Which D2E role becomes which WebAPI role:

| D2E role | WebAPI role |
|---|---|
| Admin | `admin` |
| Viewer | `anonymous` |
| Researcher on data source S | `cohort reader`, `cohort creator`, `concept set creator`, and `Source user (S)` if S is a WebAPI-type data source |
| User Admin, Job Runner, Dashboard Viewer, View Study Results, ETL Mapping Contributor | none set up in this repo, so WebAPI ignores the name |

`S` is the data source id. The portal registers each WebAPI source with the data source id as its key, and WebAPI names the role after the key.

## 3. Demo steps

1. In the admin portal, open the Users page. Add a test user. Point out that it starts with Viewer.
2. Give the user Researcher on a WebAPI-type data source.
3. Show the membership: `select * from usermgmt.user_group order by created_date desc limit 5;` (or call `GET /usermgmt/api/me/roles` as that user).
4. Log in as the test user. In dev tools, decode the access token. Show the `roles` claim with `role.researcher.<code>`, `cohort reader` and `Source user (<id>)`.
5. Open Atlas. Then run the SQL in section 6 to show the same names in `webapi.sec_user_role`.
6. Open `plugins/functions/package.json`, search `user-group/overview`. Show the path rule and that only Admin and User Admin hold its scope.

About 5 minutes.

## 4. Code map

**usermgmt function**

| Path | What it does |
|---|---|
| `plugins/functions/alp-usermgmt/src/routes/` | All routers. `routes/index.ts` mounts them under `/usermgmt/api`. |
| `plugins/functions/alp-usermgmt/src/services/UserGroupService.ts` | Grant and remove roles. `syncRoleToLogto` pushes names to the identity provider (trex by default, despite the name). `removableRoleNames` keeps a name another membership still needs. |
| `plugins/functions/alp-usermgmt/src/services/MemberService.ts` | Add, delete and activate users, in Postgres and the identity provider. |
| `plugins/functions/alp-usermgmt/src/services/StudyAccessRequestService.ts` | Data source access requests. Approve calls the same grant code as a manual grant. |
| `plugins/functions/alp-usermgmt/src/api/TrexIdpAPI.ts`, `LogtoAPI.ts`, `WebAPI.ts` | Calls to trex, Logto and WebAPI. `WebAPI.ts` has the login sync and `deleteUserAccess`. |
| `plugins/functions/alp-usermgmt/src/authz-freshness.ts` | The stale token rule. |
| `plugins/functions/_shared/idp/roles.ts` | Role names and how they turn into WebAPI names (`canonicalRoleNames`). |
| `plugins/functions/alp-usermgmt-init/src/db/` | `usermgmt` schema migrations and the seed of the system groups. |

**Route scopes and WebAPI setup**

| Path | What it does |
|---|---|
| `plugins/functions/package.json` | `trex.functions.roles` (role to scopes) and `trex.functions.scopes` (path rule to scopes). |
| `plugins/functions/portal/src/webapi/webapi-source.service.ts` | Registers or deletes a WebAPI source for each data source. |
| `services/atlas-db-init/` | SQL that trex runs on every start: WebAPI permissions, `Source user` repair, `sec_external_role_map`. |
| trex repo: `core/server/middleware/plugin-authz.ts` | `d2eAuthn`, the scope gate. Not in this repo. |
| trex repo: `core/server/d2e-compat/lib/token-exchange.ts` | The `/WebAPI` proxy token exchange. Not in this repo. |

**Portal**

| Path | What it does |
|---|---|
| `plugins/ui/apps/portal/src/axios/user-mgmt.ts` | Portal client, one method per endpoint. |
| `plugins/ui/apps/portal/src/containers/auth/oidc/OidcLoginSilent.tsx` | Login: loads roles, then calls the WebAPI sync. |
| `plugins/ui/apps/portal/src/plugins/SystemAdmin/UserOverview/` | Users page and the per-user data source permissions dialog. |
| `plugins/ui/apps/portal/src/config/index.ts` | Role labels shown in the UI. |

## 5. Where the data is stored

- `usermgmt.user`: one row per user. `idp_user_id` is the identity provider's subject. `authz_changed_at` is stamped on every grant, removal and activation change.
- `usermgmt.b2c_group`: one row per role and scope. "b2c" is a leftover name from Azure B2C.
- `usermgmt.user_group`: memberships.
- `usermgmt.group_access_request`: access requests, status pending, `Approved` or `Rejected`.
- trex identity provider: accounts and role names.
- `webapi.sec_user`, `sec_role`, `sec_user_role`, `sec_external_role_map`: WebAPI's copy. `sec_user.login` is the `idp_user_id`.

## 6. Run and debug locally

- Logs: `npm run logs` (root `package.json`).
- "Has the role, cannot see it". Check each place in order:
  1. Postgres: `GET /usermgmt/api/me/roles` as the user, or the Users page.
  2. Token: decode it. If the name is missing, the token is old. Sign in again.
  3. WebAPI: run this before any `/WebAPI` call, because each call resyncs and hides the old state:
     ```sql
     select r.name from webapi.sec_user u
     join webapi.sec_user_role ur on ur.user_id = u.id
     join webapi.sec_role r on r.id = ur.role_id
     where u.login = '<idp_user_id>';
     ```
     If a name is in the token but not here, check `sec_external_role_map`.
  4. A 403 from D2E: find the first path rule in `plugins/functions/package.json` that matches the URL and method, and check which roles hold its scopes.
- Tests: in `plugins/functions/alp-usermgmt`, run `deno test --no-check --allow-all src/ tests/`. There is no task for it in `deno.json`.

## 7. Traps for new developers

- **The first matching rule wins, not the most specific one.** A broad path rule listed early hides a narrower one below it. Proof: `GET /usermgmt/api/me/is_token_valid_internal` matches `^/usermgmt/api/me` first, so the `usermgmt.me.jupyter` rule below it is never used (`trex.functions.scopes` in `plugins/functions/package.json`, `REQUIRED_URL_SCOPES.find` in `d2eAuthn`).
- **A role edit can be undone at the next login.** With `IDP__AUTO_PROVISION_USERS=true`, roles owned by an upstream group or by PhysioNet are rewritten at each login (see "Source of truth" in section 1). Change the group upstream, not the Users page.
- **WebAPI is not updated when an admin changes a role.** It learns the new roles on the user's next `/WebAPI` call with a refreshed token. Proof: the only portal caller of `syncWebApiRoles` is `OidcLoginSilent.tsx`.
- **Researcher alone cannot run the login sync.** `me/sync-webapi-roles` needs `usermgmt.me`, which only Admin and Viewer hold. New users get Viewer, so this bites only if someone removes it. Proof: `trex.functions.roles` in `plugins/functions/package.json`; Viewer group in `MemberRouter.ts` `/tenant/add`.
- **Transform to WebAPI loses grants.** Researcher grants on the old snapshot are not moved. Re-grant them by hand. Proof: the warning in `transformToWebApi` in `plugins/functions/portal/src/dataset/command/dataset-command.service.ts`.
- **Approving a request sends no email and does not roll back on error.** Proof: `handleRequest` in `StudyAccessRequestService.ts` (email code commented out, no `trx.rollback()` in `catch`).
- **`Source user (S)` exists only for WebAPI-type data sources.** A researcher on another type gets the cohort and concept set roles but no source role. Proof: `datasetResearcherScopes` in `plugins/functions/_shared/idp/roles.ts`.

## 8. Good first tasks

Suggestions only. These are not existing tickets.

1. Add `trx.rollback()` to the `catch` in `StudyAccessRequestService.handleRequest`, with a test.
2. Write a small check (a test over `plugins/functions/package.json`) that fails when a path rule is hidden by an earlier, broader rule.
3. Rename `syncRoleToLogto` to a name that fits both trex and Logto.
4. Add a `test` task to `plugins/functions/alp-usermgmt/deno.json` and run it in CI.

## Recipe: add a role or a route scope

**A new route that an existing role may call:**

1. Pick a scope name, for example `usermgmt.myFeature.read`.
2. Add it to each role that needs it in `trex.functions.roles` in `plugins/functions/package.json`. Admin skips the check, but list it there too to match the other entries.
3. Add a path rule in `trex.functions.scopes`: `{ "path": "^/usermgmt/api/my-feature", "scopes": [...], "httpMethods": [...] }`. Put it above any broader rule that also matches the path.
4. Restart the stack and call the route as a user without the role. Expect 403.

**A new role** touches more places. Read how ETL Mapping Contributor was added and follow the same steps:

- Name and token name: `ROLES`, `LOGTO_ROLES` and `LOGTO_ROLE_NAMES` in `plugins/functions/_shared/idp/roles.ts`.
- System group seed: `plugins/functions/alp-usermgmt-init/src/db/seeds/00_b2c_group.ts`.
- Grant logic: `plugins/functions/alp-usermgmt/src/services/roles/ETLMappingContributorService.ts`.
- Scopes: `trex.functions.roles` in `plugins/functions/package.json`.
- UI label: `ALP_ROLES` in `plugins/ui/apps/portal/src/config/index.ts`.
- If Atlas must know it: a matching WebAPI role, set up in `services/atlas-db-init/`.
