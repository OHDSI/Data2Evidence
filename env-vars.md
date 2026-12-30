# Environment Variables

| key                                             | type           | comment                                                                             |
| ----------------------------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| `CADDY__D2E__PUBLIC_FQDN`                       | string         | Public FQDN                                                                         |
| `CADDY__HSTS`                                   | string         | Strict-Transport-Security value Caddy sends, e.g. `max-age=31536000`. Unset by default, which leaves upstream values unchanged. |
| `CADDY_HTTP_PORT`                               | number         | Host port for plain HTTP. Defaults to 41180. Set to 0 for a Docker-assigned port in CI. |
| `D2E_CPU_LIMIT`                                 | string         | Dynamically Calculated Limit                                                        |
| `D2E_FUNCTION_WATCH` | boolean or JSON map | Hot reload of `plugins/functions` only. Set `true` for all functions or `{"demo":true}` for selected directories. Defaults to `false`. |
| `D2E_MEMORY_LIMIT`                              | string         | Dynamically Calculated Limit                                                        |
| `DB_CREDENTIALS__INTERNAL__DECRYPT_PRIVATE_KEY` | rsaPrivateKey  | To Encrypt Dbcredentials Entered In Admin>Setup>Databases>Configure (No Passphrase) |
| `DB_CREDENTIALS__INTERNAL__PUBLIC_KEY`          | x509publicKey  | To Encrypt Database Credentials String                                              |
| `DOCKER_TAG_NAME`                               | string         | default tag                                                                         |
| `ENV_TYPE`                                      | string         | local or remote ; also refers to .env.${ENV_TYPE}                                   |
| `GH_TOKEN`                                      | string         | GitHub Token Passed To Trex                                                         |
| `LOGTO_API_M2M_CLIENT_ID`                       | password       | Logto Api M2m Client Id                                                             |
| `LOGTO_API_M2M_CLIENT_SECRET`                   | password       | Logto Api M2m Client Secret                                                         |
| `LOGTO__D2E_APP__CLIENT_ID`                     | string         | Logto Alp App Client Id                                                             |
| `LOGTO__D2E_APP__CLIENT_SECRET`                 | password       | Logto Alp App Client Secret                                                         |
| `LOGTO__D2E_DATA__CLIENT_ID`                    | string         | Logto Alp Data Client Id                                                            |
| `LOGTO__D2E_DATA__CLIENT_SECRET`                | password       | Logto Alp Data Client Secret                                                        |
| `LOGTO__D2E_SVC__CLIENT_ID`                     | string         | Logto Alp Svc Client Id                                                             |
| `LOGTO__D2E_SVC__CLIENT_SECRET`                 | password       | Logto Alp Svc Client Secret                                                         |
| `LOGTO__CLIENTID_PASSWORD__BASIC_AUTH`          | base64 encoded | From `LOGTO_API_M2M_CLIENT_ID` & `LOGTO_API_M2M_CLIENT_SECRET`                      |
| `LOGTO__SELF_BASE_URL`                          | string         | Base URL Logto's bundled connectors use to reach Logto's own API; must be a name the internal certificate covers |
| `MINIO__SECRET_KEY`                             | password       | Meilisearch Secret_Key                                                              |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                   | url            | OTLP collector endpoint, e.g. `http://jaeger:4318`. Empty disables export.          |
| `OTEL_EXPORTER_OTLP_HEADERS`                    | string         | Optional OTLP exporter headers, e.g. `key=value,key2=value2`.                       |
| `OTEL_EXPORTER_OTLP_PROTOCOL`                   | string         | OTLP wire protocol, e.g. `grpc` or `http/protobuf`.                                 |
| `OTEL_SERVICE_NAME`                             | string         | Service name reported in emitted spans.                                             |
| `PG_ADMIN_PASSWORD`                             | password       | Admin Permissions                                                                   |
| `PG_SUPER_PASSWORD`                             | password       | All Permissions                                                                     |
| `PG_WRITE_PASSWORD`                             | password       | Write Permissions Only                                                              |
| `PG__LOGTO_MANAGER_PASSWORD`                    | string         |
| `SQL_TRANSLATOR`                                | string         | HANA SQL translator for DuckDB/PostgreSQL: `sqlrender-rs` (default), `legacy` or `shadow` |
| `TLS__CADDY_DIRECTIVE`                          | string         | Generate self-signed or public x509 certificate                                     |
| `TLS__EXTRA__CA_CRTS`                           | string         | Extra trust anchors for non-internal upstreams; concatenated PEM blocks with real newlines |
| `TLS__INTERNAL__DOMAIN`                         | string         | Internal DNS domain for service-to-service TLS; must match the certificate SAN (default `d2e.local`) |
| `TREX_OTEL_ENABLED`                             | bool           | Passes `--enable-otel` to trex; empty/unset keeps telemetry off (default).          |
| `USERMGMT__AUTO_PROVISION_ENABLED`              | bool           | Auto-create a usermgmt.user row on first federated OIDC login (default `false`).    |
| `USERMGMT__AUTO_PROVISION_CONNECTORS`           | csv            | Logto social-connector targets allowed to auto-provision (e.g. `physionet,oidc`).   |
| `USERMGMT__AUTO_PROVISION_DEFAULT_TENANT_ID`    | uuid           | Tenant for the default TENANT_VIEWER group; falls back to `APP__TENANT_ID`.         |
| `USERMGMT__AUTO_PROVISION_ROLE_HOOK_URL`        | url            | Optional. POSTs `{idpUserId,email,connectorId,accessToken}` and merges `{roles:[]}`.|
| `USERMGMT__AUTO_PROVISION_ROLE_HOOK_SECRET`     | password       | Optional bearer token sent to the role hook.                                        |
| `USERMGMT__AUTO_PROVISION_ROLE_HOOK_TIMEOUT_MS` | number         | Role hook abort timeout in ms (default `5000`).                                     |
| `USERMGMT__ENTITLEMENTS_SYNC_ENABLED`           | bool           | Reconcile STUDY_RESEARCHER groups against the upstream IdP's entitlements view on every login (default `false`). |
| `USERMGMT__ENTITLEMENTS_PHYSIONET_BASE_URL`     | url            | PhysioNet base URL the entitlements sync calls (e.g. `https://physionet.org`).      |
| `USERMGMT__ENTITLEMENTS_TIMEOUT_MS`             | number         | Entitlements fetch abort timeout in ms (default `10000`).                           |
| `USERMGMT__ENTITLEMENTS_TOKEN_CLAIM`            | string         | JWT claim name carrying the upstream access token (default `physionet_access_token`). |
| `USERMGMT__ENTITLEMENTS_DATASET_MAPPING`        | json           | Fallback map of `token_dataset_code` → PhysioNet `slug/version` used when the `portal.dataset` PhysioNet columns are absent, e.g. `{"mimic-iv":"mimiciv/2.2"}`. |
| `IDP__GROUP_ROLE_MAPPING`                       | json           | Maps upstream IdP groups to d2e roles for federated logins, keyed by the token's `idp_provider`: `{"<provider>":{"<d2e scope>":"<upstream group id>"}}`, e.g. `{"entra":{"role.systemadmin":"1f0e...","role.researcher.demo":"9ab3..."}}`. The keys must be the scope strings the reconciliation already understands (`role.systemadmin`, `role.useradmin`, `role.dashboardviewer`, `role.researcher.<dataset_code>`), not human-readable role names. Unset/empty or malformed means no group maps to a role. |
| `LOGTO__SOCIAL_SIGNIN_TARGETS`                  | csv            | Logto social-connector targets to enable on the sign-in screen. Defaults to the target of `LOGTO__CONNECTOR_CONFIG`. |
| `LOGTO__ENABLE_REGISTRATION`                    | bool           | Show the self-service Register button on the sign-in screen (`SignInAndRegister`). Default `false` so connectors like Entra keep a pure sign-in screen; set `true` for self-registration (e.g. PhysioNet). |
| `D2E_IDP_MODE`                                  | string         | `trex` (default) or `logto-federated`. `logto-federated` keeps Logto as an upstream sign-in option of the trex identity provider and migrates existing Logto users to trex on every start. Written once by `d2e init` / `d2e start`; see [`docs/logto-federation-upgrade.md`](docs/logto-federation-upgrade.md). |
| `D2E__LOGTO_UPSTREAM__CLIENT_ID`                | string         | Logto application trex signs users in through (federated mode). Set from `LOGTO__D2E_APP__CLIENT_ID` by `docker-compose-logto-federation.yml`. |
| `D2E__LOGTO_UPSTREAM__CLIENT_SECRET`            | password       | Secret of `D2E__LOGTO_UPSTREAM__CLIENT_ID`. |
| `TREX_FEDERATION_ENABLED`                       | bool           | Enables trex's federated sign-in endpoints (`/trex/auth/v1/authorize`, `/callback`). Set by the federation overlay. |
| `TREX_FEDERATION_REDIRECT_URI`                  | url            | Callback URI trex sends to upstream providers; must match the URI registered at the provider exactly. |
| `TREX__FEDERATION_ADMIN_URL`                    | url            | trex federation admin API, used by the IdP migration to register providers and link identities. |
| `D2E_IDP`                                       | string         | Identity provider d2e-compat and the setup scripts authenticate against. `trex`. |
| `TREX__AUTH_URL`                                | url            | trex native auth API (`/trex/auth/v1`), used by usermgmt to create accounts. |
| `D2E__SEED_USER`                                | json           | JSON `{username, initialPassword}` of the initial account created in trex on a new installation. Not added to installations upgraded from Logto. |
| `TREX_OIDC_INTERNAL_BASE`                       | url            | Origin server-side OIDC calls use when the public FQDN does not resolve inside the container (local, CI). |
| `AI_CONFIG_ENCRYPTION_KEY` | password | Base64 of exactly 32 random bytes. Encrypts API keys stored under Setup > AI configuration. Generated by `d2e init`; deployments created earlier must add it by hand. Never change it after use: stored keys become unreadable. |
| `FHIR__API_KEY` | password | Shared key fhir-gateway sends to the FHIR server. Generated by `d2e init`; optional for deployments created earlier. |
| `TREX_AUTHENTICATOR_PASSWORD` | password | Password trex sets for the `authenticator` database role. Generated by `d2e init`; optional for deployments created earlier. The `DATABASE_URL` user must be allowed to alter that role. |

## Network federation (network-api)

The `network-api` function (`plugins/functions/network-api`) is inactive until these are set.

| key                          | type     | comment                                                                            |
| ----------------------------- | -------- | ----------------------------------------------------------------------------------- |
| `NETWORK_COGNITO_DOMAIN`      | url      | Cognito hosted-UI domain for the site's machine-to-machine client credentials flow. |
| `NETWORK_CENTRAL_API_URL`     | url      | Base URL of the central network API this site registers with and calls.            |
| `NETWORK_MACHINE_CLIENT_ID`   | string   | Per-site Cognito confidential client id used for the client-credentials grant.      |
| `NETWORK_CLIENT_SECRET`       | password | Per-site Cognito confidential client secret paired with `NETWORK_MACHINE_CLIENT_ID`. |
| `NETWORK_TOKEN_SCOPE`         | string   | Optional OAuth scope requested on the client-credentials token exchange.            |
| `NETWORK_ENC_KEY`             | password | Key used to encrypt stored network credentials at rest.                             |

### Coordinated Trex updates

Enforcement requires a Trex build supporting these settings. New installations set the required flag and version 1 during initialization. In Compose
set the variables on the Trex service. Helm uses the same names in global.secrets.
Restart the replicas at each step and check gateway health.

* Set `FHIR__API_KEY_REQUIRED=true` with `FHIR__API_KEY`. Stage
  `FHIR__API_KEY_NEXT` and an absolute `FHIR__API_KEY_CUTOVER` (Unix seconds,
  within 24 hours). After every server accepts both, set `FHIR__GATEWAY_KEY`
  to the next value. Verify the gateway before the deadline. Promote the new
  value to `FHIR__API_KEY`, then clear the three temporary variables together.
  Keep the new value on rollback.
* For an authenticator change, update `TREX_AUTHENTICATOR_PASSWORD` and
  increment `TREX_AUTHENTICATOR_VERSION` (initially 1) in the same deployment.
  Drain old instances first. Use the latest version and password on rollback.
