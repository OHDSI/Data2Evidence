# Direct PhysioNet sign-in

Use Trex v0.5.0-beta.4 or newer in native mode. Choose one direct provider
per installation. The existing Logto command remains available separately.
If migrating users from Logto, link verified upstream subjects to existing
Trex accounts first. A matching email does not transfer ownership.

1. Register an OIDC client on PhysioNet with web redirect URI
   `https://<public-host>[:port]/trex/auth/v1/callback`. Allow the scopes
   `openid profile email credentialing:read`.
2. Copy [.env.physionet-direct.example](../.env.physionet-direct.example)
   to `.env.physionet-direct` and supply the credentials. Use an HTTPS
   issuer origin without a trailing slash. Protect both the input and the
   generated `.env.local.physionet-direct` as secrets.
3. Map each D2E dataset code to its PhysioNet slug and version. Replace
   the demo mapping before deployment. Enable automatic provisioning only
   if PhysioNet users should be able to create D2E accounts.
4. Run `npm run start:physionet-direct` and select **Sign in with PhysioNet**.
   Check the researcher grant for a mapped dataset and verify that a
   second user without access receives no grant. Native admin remains available.

Trex holds the upstream tokens. D2E checks the dataset-access API through
the service-only federation endpoint. An explicit denial or unknown dataset
removes the corresponding membership. Temporary errors preserve existing
membership until a successful sync. No group mapping is required.

## Local test

For the Playwright mock only, set `PHYSIONET__DIRECT_ISSUER=http://host.docker.internal:8000`
and `PHYSIONET__DIRECT_MOCK=true` in the direct env file. Use dummy client
credentials and the demo mapping. Ensure the container can reach the host.
In `tests/e2e`, copy `.env.physionet.example` to `.env.physionet`, supply mock
credentials, set `E2E_PHYSIONET_DIRECT=true` and run `npm run test:idp:physionet`.
For a real account, use the registered HTTPS issuer, omit the mock setting,
set `PHYSIONET_UPSTREAM=real` and supply the expected researcher role.
