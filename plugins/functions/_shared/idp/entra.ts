import type { FederationAdmin } from './migration/federation-admin.ts'
import type { IdpMode } from './mode.ts'

interface EntraConfig {
  tenantId: string
  clientId: string
  clientSecret: string
  groupsClaim: string
  autoProvision: boolean
}

const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

// D2E owns the "entra" registration. The provider id also namespaces the
// idp_groups claim in IDP__GROUP_ROLE_MAPPING. Never infer it from Logto credentials.
export async function configureEntra(
  mode: IdpMode, config: EntraConfig,
  admin: Pick<FederationAdmin, 'upsertProvider' | 'setProviderEnabled'>
): Promise<void> {
  // With federation off there is no sign-in route. If Logto enables it later,
  // retire any previous direct registration without deleting account links.
  if (mode === 'trex' && !config.tenantId) return
  if (mode === 'logto-federated') {
    await admin.setProviderEnabled('entra', false, { attempts: 2 })
    return
  }
  try {
    if (!guid.test(config.tenantId) || !guid.test(config.clientId) || !config.clientSecret.trim()) {
      throw new Error('Direct Entra requires tenant and client GUIDs and a client secret')
    }
    if (config.groupsClaim !== 'groups' && config.groupsClaim !== 'roles') {
      throw new Error('ENTRA__DIRECT_GROUPS_CLAIM must be groups or roles')
    }
    const authority = 'https://login.microsoftonline.com/' + config.tenantId.toLowerCase()
    await admin.upsertProvider('entra', {
      displayName: 'Microsoft Entra ID',
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      issuer: authority + '/v2.0',
      authorizationEndpoint: authority + '/oauth2/v2.0/authorize',
      // Do not ask for email: Entra does not attest email_verified. Trex
      // provisions by provider + subject and supplies its own local address.
      scopes: 'openid profile',
      groupsSource: 'claim',
      groupsClaim: config.groupsClaim,
      autoProvision: config.autoProvision,
      enabled: true
    })
  } catch (error) {
    // Don't keep offering an old tenant if a configuration change failed.
    await admin.setProviderEnabled('entra', false, { attempts: 2 })
    throw error
  }
}
