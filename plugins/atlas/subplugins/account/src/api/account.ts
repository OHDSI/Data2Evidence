import { apiFetch } from './client'
import type { LegalSection, PortalTarget } from '../utils/routes'

export interface Me {
  id: string
  username: string
}

export function getMe(token: string | null): Promise<Me> {
  return apiFetch<Me>('/usermgmt/api/me', { token })
}

export async function changeMyPassword(oldPassword: string, password: string, token: string | null): Promise<void> {
  await apiFetch('/usermgmt/api/me/password', { method: 'PUT', body: { oldPassword, password }, token })
}

export async function deleteMe(token: string | null): Promise<void> {
  await apiFetch('/usermgmt/api/me', { method: 'DELETE', token })
}

interface UserGroups {
  alp_role_system_admin?: unknown
  alp_role_user_admin?: unknown
  alp_role_etl_mapping_contributor?: unknown
  alp_role_study_researcher?: unknown[]
  alp_role_tenant_viewer?: unknown[]
}

// Same rules as the portal's canAccessResearcherPortal, canAccessSystemAdminPortal and canAccessEtlPortal.
export async function getPortalAccess(userId: string, token: string | null): Promise<PortalTarget[]> {
  const groups = await apiFetch<UserGroups>('/usermgmt/api/user-group/list', { method: 'POST', body: { userId }, token })
  const atlas = Boolean(groups?.alp_role_study_researcher?.length) || Boolean(groups?.alp_role_tenant_viewer?.length)
  const admin = Boolean(groups?.alp_role_system_admin) || Boolean(groups?.alp_role_user_admin)
  const etl = admin || Boolean(groups?.alp_role_etl_mapping_contributor)
  const access: Record<PortalTarget, boolean> = { atlas, admin, etl }
  return (Object.keys(access) as PortalTarget[]).filter(target => access[target])
}

export interface LegalText {
  section: LegalSection
  content: string
}

const LEGAL_TYPES: LegalSection[] = ['terms-of-use', 'privacy-policy', 'imprint']

// The *-display flags are "1" when an admin has enabled that text.
export async function getEnabledLegalTexts(): Promise<LegalText[]> {
  const types = LEGAL_TYPES.flatMap(type => [type, `${type}-display`])
  const configs = await apiFetch<Record<string, string | undefined>>(
    `/system-portal/config/public/types?types=${encodeURIComponent(JSON.stringify(types))}`,
  )
  return LEGAL_TYPES.filter(type => configs?.[`${type}-display`] === '1').map(section => ({
    section,
    content: configs?.[section] ?? '',
  }))
}
