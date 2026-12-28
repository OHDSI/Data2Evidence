# Atlas and Sibyl authentication pilot

Use a trex image with the D2E browser session and native exchange routes.
The default image pin is unchanged. Upgrade the image first and verify
`GET /trex/d2e/capabilities` responds with JSON. Update the Atlas and Sibyl
plugins next. Older hosts keep their existing token handling.

| Compose variable | Helm global.authPilot key | Purpose |
| --- | --- | --- |
| D2E_WEBAPI_AUTH_METRICS | webapiMetrics | Count WebAPI exchanges, joins and forwarded requests |
| TREX_SCOPE_SHADOW | scopeShadow | Log differences between scope rules without enforcing them |
| D2E_NATIVE_EXCHANGE | nativeExchange | Move /trex-token from the worker to trex core |
| D2E_BROWSER_ORIGIN | browserOrigin | Exact HTTPS origin with no trailing slash, e.g. https://atlas.example |

All switches default off. Use the last two only on a single trex instance
with D2E_IDP=trex and a configured portal client and resource. Keep them
off on Logto-backed Helm installations. Check case-folded WebAPI logins
for collisions and verify ownership before enabling either switch.
The native exchange issues ordinary user credentials. Review any existing
dependency on D2E system administrators receiving trex administrator access.

The host exposes `window.ohdsiRequest(operation, params)` for GraphQL and
cohort reads. A disabled capability returns undefined before sending an
operation. A denial or network failure never triggers an alternate credential.
Atlas still owns the OIDC sign-in and refresh flow and retains its existing
browser tokens. Each pilot tab acquires a short-lived handle tied to a secure
HttpOnly cookie. Signing out revokes the browser grants and continues the
existing logout flow.

Pilot with two accounts, two tabs and disjoint datasets. Check concurrent
reads, role removal, token refresh, logout and account switch. Verify that
401 and 403 responses cause no extra requests. Check existing direct WebAPI
sessions separately. Keep WebAPI session caching disabled. Roll back by
clearing the origin and disabling native exchange, restarting trex to drain
the in-memory grants, then reloading clients.
