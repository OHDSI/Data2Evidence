export const env = {
  D2E_IDP_MODE: Deno.env.get('D2E_IDP_MODE'),
  PHYSIONET: {
    issuer: Deno.env.get('PHYSIONET__DIRECT_ISSUER') || '',
    clientId: Deno.env.get('USERMGMT__ENTITLEMENTS_PHYSIONET_CLIENT_ID') || '',
    clientSecret: Deno.env.get('USERMGMT__ENTITLEMENTS_PHYSIONET_CLIENT_SECRET') || '',
    autoProvision: Deno.env.get('USERMGMT__AUTO_PROVISION_ENABLED') === 'true' &&
      Deno.env.get('USERMGMT__AUTO_PROVISION_CONNECTORS')?.split(',').some(id => id.trim() === 'physionet') === true,
  },
  ENTRA: {
    tenantSubdomain: Deno.env.get('ENTRA__DIRECT_TENANT_SUBDOMAIN') || '',
    tenantId: Deno.env.get('ENTRA__DIRECT_TENANT_ID') || '',
    clientId: Deno.env.get('ENTRA__DIRECT_CLIENT_ID') || '',
    clientSecret: Deno.env.get('ENTRA__DIRECT_CLIENT_SECRET') || '',
  },
  LOGTO_ISSUER: Deno.env.get('LOGTO__ISSUER') ?? '',
  LOGTO_UPSTREAM_CLIENT_ID: Deno.env.get('D2E__LOGTO_UPSTREAM__CLIENT_ID') ?? '',
  LOGTO_UPSTREAM_CLIENT_SECRET: Deno.env.get('D2E__LOGTO_UPSTREAM__CLIENT_SECRET') ?? '',
  // The public origin; its /oidc/auth is Logto's authorize endpoint through the gateway.
  PUBLIC_ORIGIN: Deno.env.get('TREX_OIDC_ISSUER') ?? '',
  TREX_FEDERATION_ADMIN_URL: Deno.env.get('TREX__FEDERATION_ADMIN_URL') ?? '',
  TREX_ROLES_ADMIN_URL: Deno.env.get('TREX__ADMIN_URL') ?? '',
  SERVICE_ROLE_KEY: Deno.env.get('TREX__SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  USER_DOMAIN: Deno.env.get('IDP__INITIAL_USER__DOMAIN') ?? 'd2e.local',
  TREX_AUTH_URL: Deno.env.get('TREX__AUTH_URL') ?? '',
  SEED_USER: Deno.env.get('D2E__SEED_USER'),
  // The configured initial admin: adopted into its Logto subject (see run.ts
  // adoptSeedAdmin), and on a trex install the usermgmt row whose subject
  // resolves the seed account once its password has been changed.
  INITIAL_USER_NAME: Deno.env.get('IDP__INITIAL_USER__NAME') ?? '',
  INITIAL_USER_UUID: Deno.env.get('IDP__INITIAL_USER__UUID') ?? '',
  // Whether the Logto provider trex registers may auto-provision a first-time
  // federated user. Same flag usermgmt reads for the usermgmt-row side, so one
  // switch turns on both halves of connector auto-provisioning.
  AUTO_PROVISION_USERS: Deno.env.get('IDP__AUTO_PROVISION_USERS') === 'true',
  // Logto's own database role, which owns logto.users and so bypasses its
  // row-level policy; see KnexMigrationStore. Empty on a trex-mode install,
  // which has no Logto schema to read.
  PG_LOGTO_USER: Deno.env.get('PG__LOGTO_MANAGER_USER') ?? '',
  PG_LOGTO_PASSWORD: Deno.env.get('PG__LOGTO_MANAGER_PASSWORD') ?? ''
}
