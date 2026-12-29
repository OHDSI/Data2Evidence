import type { FederationAdmin } from './migration/federation-admin.ts'
import type { IdpMode } from './mode.ts'

interface PhysioNetConfig {
  issuer: string
  clientId: string
  clientSecret: string
  autoProvision: boolean
}

export async function configurePhysioNet(
  mode: IdpMode, config: PhysioNetConfig, hasEntra: boolean,
  admin: Pick<FederationAdmin, 'upsertProvider' | 'setProviderEnabled'>
) {
  const { issuer, clientId, clientSecret, autoProvision } = config
  if (mode === 'trex' && !issuer && !hasEntra) return
  const disable = () => admin.setProviderEnabled('physionet', false, { attempts: 2 })
  if (mode === 'logto-federated' || !issuer) {
    await disable()
    return
  }
  try {
    if (hasEntra) throw new Error('Configure one direct provider at a time')
    for (const id of ['entra', 'entra_external']) await admin.setProviderEnabled(id, false, { attempts: 2 })
    const mock = issuer === 'http://host.docker.internal:8000'
    const origin = new URL(issuer)
    if ((!mock && origin.protocol !== 'https:') || origin.origin !== issuer || !clientId.trim() || !clientSecret.trim()) {
      throw new Error('Direct PhysioNet requires an HTTPS origin and client credentials')
    }
    await admin.upsertProvider('physionet', {
      displayName: 'PhysioNet', issuer, clientId, clientSecret,
      authorizationEndpoint: (mock ? 'http://localhost:8000' : issuer) + '/oauth/authorize/',
      scopes: 'openid profile email credentialing:read',
      groupsSource: 'none', enabled: true, autoProvision
    })
  } catch (error) {
    await disable()
    throw error
  }
}
