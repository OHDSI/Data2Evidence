import type { FederationAdmin } from './migration/federation-admin.ts'
import type { IdpMode } from './mode.ts'

interface EntraConfig {
  tenantId: string
  tenantSubdomain?: string
  clientId: string
  clientSecret: string
  groupsClaim: string
  autoProvision: boolean
}

const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

// Distinct provider IDs prevent a customer identity from inheriting a workforce
// account or its role mapping. Only one direct directory is active at a time.
export async function configureEntra(
  mode: IdpMode, config: EntraConfig,
  admin: Pick<FederationAdmin, 'upsertProvider' | 'setProviderEnabled'>
): Promise<void> {
  // With federation off there is no sign-in route. If Logto enables it later,
  // retire any previous direct registration without deleting account links.
  if (mode === 'trex' && !config.tenantId) return
  const subdomain = config.tenantSubdomain?.toLowerCase()
  const provider = subdomain ? 'entra_external' : 'entra'
  const other = subdomain ? 'entra' : 'entra_external'
  await admin.setProviderEnabled(other, false, { attempts: 2 })
  if (mode === 'logto-federated') {
    await admin.setProviderEnabled(provider, false, { attempts: 2 })
    return
  }
  try {
    if (!guid.test(config.tenantId) || !guid.test(config.clientId) || !config.clientSecret.trim()) {
      throw new Error('Direct Entra requires tenant and client GUIDs and a client secret')
    }
    if (subdomain && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
      throw new Error('ENTRA__DIRECT_TENANT_SUBDOMAIN must be a single CIAM subdomain label')
    }
    if (!subdomain && config.groupsClaim !== 'groups' && config.groupsClaim !== 'roles') {
      throw new Error('ENTRA__DIRECT_GROUPS_CLAIM must be groups or roles')
    }
    const tenant = config.tenantId.toLowerCase()
    const authority = subdomain
      ? `https://${subdomain}.ciamlogin.com/${tenant}`
      : `https://login.microsoftonline.com/${tenant}`
    await admin.upsertProvider(provider, {
      displayName: subdomain ? 'Microsoft Entra External ID' : 'Microsoft Entra ID',
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      // CIAM publishes discovery under the tenant name but signs tokens
      // with the tenant GUID as both the issuer host label and path.
      issuer: subdomain ? `https://${tenant}.ciamlogin.com/${tenant}/v2.0` : authority + '/v2.0',
      ...(subdomain ? { discoveryUrl: authority + '/v2.0/.well-known/openid-configuration' } : {}),
      authorizationEndpoint: authority + '/oauth2/v2.0/authorize',
      // Do not ask for email: Entra does not attest email_verified. Trex
      // provisions by provider + subject and supplies its own local address.
      scopes: 'openid profile',
      groupsSource: subdomain ? 'none' : 'claim',
      ...(!subdomain ? { groupsClaim: config.groupsClaim } : {}),
      autoProvision: config.autoProvision,
      enabled: true
    })
  } catch (error) {
    // Don't keep offering an old tenant if a configuration change failed.
    await admin.setProviderEnabled(provider, false, { attempts: 2 })
    throw error
  }
}
