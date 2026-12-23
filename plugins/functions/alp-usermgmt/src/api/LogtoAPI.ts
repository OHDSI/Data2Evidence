import { Service } from 'typedi'
import { del, get, patch, post } from './request-util'
import { BaseIDPAPI } from './BaseIDPAPI'
import { ILogtoUser, ILogtoUserCreated, ILogtoRole } from '../types'
import { env } from '../env'
import { datasetResearcherScopes, sourceUserScopeName } from '../const'

@Service()
export class LogtoAPI extends BaseIDPAPI {
  private roleCache: Map<string, string> = new Map() // roleName -> roleId
  private resourceId: string | null = null

  private async getResourceId(): Promise<string> {
    if (this.resourceId) return this.resourceId

    const resources = await this.fetchAllPages<{ id: string; indicator: string; isDefault?: boolean }>('/api/resources')

    // Find the application resource (set as default during post-init), not the Management API
    const resource = resources.find(r => r.isDefault)
    if (!resource) {
      throw new Error('Default application resource not found in Logto')
    }

    this.resourceId = resource.id
    return resource.id
  }

  private async ensureScopesForRole(roleId: string, scopeNames: string[]): Promise<void> {
    if (scopeNames.length === 0) return
    this.logger.info(`Ensuring scopes ${scopeNames.join(', ')} exist for role ${roleId}`)

    const resourceId = await this.getResourceId()
    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })

    const scopesPath = `/api/resources/${resourceId}/scopes`
    const existingScopes = await this.fetchAllPages<{ id: string; name: string }>(scopesPath)
    const roleScopesPath = `/api/roles/${roleId}/scopes`
    const roleScopeIds = new Set(
      (await this.fetchAllPages<{ id: string; name: string }>(roleScopesPath)).map(s => s.id)
    )

    const missingScopeIds: string[] = []
    for (const scopeName of new Set(scopeNames)) {
      let scope = existingScopes.find(s => s.name === scopeName)
      if (!scope) {
        this.logger.info(`Creating scope ${scopeName} on resource ${resourceId}`)
        const createResult = await post<{ id: string; name: string }>(
          `${this.baseUrl}${scopesPath}`,
          { name: scopeName, description: scopeName },
          options
        )
        scope = createResult.data
      }
      if (!roleScopeIds.has(scope.id)) {
        missingScopeIds.push(scope.id)
      }
    }

    if (missingScopeIds.length > 0) {
      this.logger.info(`Assigning ${missingScopeIds.length} scope(s) to role ${roleId}`)
      await post(`${this.baseUrl}${roleScopesPath}`, { scopeIds: missingScopeIds }, options)
    }
  }

  private async fetchAllPages<T>(path: string, pageSize = 100): Promise<T[]> {
    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    let page = 1
    const allItems: T[] = []

    while (true) {
      const url = `${this.baseUrl}${path}?page=${page}&page_size=${pageSize}`
      const result = await get<T[]>(url, options)
      allItems.push(...result.data)

      const totalNumber = Number(result.headers['total-number'])
      if (!totalNumber || allItems.length >= totalNumber) {
        break
      }
      page++
    }

    return allItems
  }
  async getUser(userId: string) {
    this.logger.info(`Get user ${userId}`)

    const options = await this.getRequestConfig('all' || '', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users/${userId}`
    const result = await get<ILogtoUser>(url, options)
    return result.data
  }

  /**
   * Return the user's SSO identities keyed by connector target (e.g. "oidc",
   * "azuread-alp", "physionet"). Used to gate auto-provisioning to a
   * specific upstream IdP. A user with no SSO identities (password
   * sign-up, etc.) gets an empty object.
   */
  async getUserSsoIdentities(idpUserId: string): Promise<Record<string, { details?: object }>> {
    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users/${idpUserId}/sso-identities`
    try {
      const result = await get<Record<string, { details?: object }>>(url, options)
      return result.data || {}
    } catch (err: any) {
      if (err?.response?.status === 404) {
        return {}
      }
      throw err
    }
  }

  /**
   * Return the user's social-connector identities keyed by connector target
   * (e.g. "physionet" for the standard OIDC connector we register). Logto
   * stores these on the user record itself; `getUser` returns the same
   * object under `.identities`, so this is a thin wrapper that normalizes
   * the empty case.
   */
  async getUserSocialIdentities(idpUserId: string): Promise<Record<string, { userId?: string; details?: object }>> {
    const user = await this.getUser(idpUserId)
    return ((user as unknown as { identities?: Record<string, { userId?: string; details?: object }> }).identities) || {}
  }

  async createUser(username: string, password: string): Promise<ILogtoUserCreated> {
    this.logger.info(`Create user ${username}`)

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users`

    const data = {
      username: username,
      password
    }

    const result = await post<ILogtoUserCreated>(url, data, options)
    return result.data
  }

  async deleteUser(idpUserId: string) {
    this.logger.info(`Delete user ${idpUserId}`)

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users/${idpUserId}`
    try {
      await del(url, options)
    } catch (err) {
      // An account that is already gone is the state the caller asked for.
      if (err?.response?.status !== 404) throw err
    }
  }

  async activateUser(idpUserId: string, active: boolean) {
    this.logger.info(`${active ? 'Activate' : 'Deactivate'} user ${idpUserId}`)

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users/${idpUserId}/is-suspended`
    const data = { isSuspended: !active }

    await patch(url, data, options)
  }

  async updatePassword(userId: string, password: string, oldPassword?: string) {
    this.logger.info(`Update password for ${userId}`)

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })

    if (oldPassword) {
      const url = `${this.baseUrl}/api/users/${userId}/password/verify`
      const data = { password: oldPassword }
      const result = await post(url, data, options)
      if (result.status !== 204 && result.status !== 200) {
        this.logger.warn('Invalid old password')
        throw new Error('Invalid old password')
      }
    }

    const url = `${this.baseUrl}/api/users/${userId}/password`
    const data = { password }
    await patch(url, data, options)
  }

  async getUsers(): Promise<ILogtoUser[]> {
    this.logger.debug('Fetching all Logto users')
    return this.fetchAllPages<ILogtoUser>('/api/users')
  }

  // ============ Role Management Methods ============

  async getRoles(): Promise<ILogtoRole[]> {
    this.logger.debug('Fetching all Logto roles')
    return this.fetchAllPages<ILogtoRole>('/api/roles')
  }

  async getRoleByName(roleName: string): Promise<ILogtoRole | undefined> {
    // Check cache first
    if (this.roleCache.has(roleName)) {
      const roleId = this.roleCache.get(roleName)!
      return { id: roleId, name: roleName, description: '', type: 'User' }
    }

    const roles = await this.getRoles()
    // Update cache
    roles.forEach(role => this.roleCache.set(role.name, role.id))

    return roles.find(r => r.name === roleName)
  }

  async createRole(roleName: string, description?: string): Promise<ILogtoRole> {
    this.logger.info(`Creating Logto role: ${roleName}`)

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/roles`
    const data = {
      name: roleName,
      description: description || `Role: ${roleName}`,
      type: 'User'
    }

    const result = await post<ILogtoRole>(url, data, options)

    // Update cache
    if (result.data?.id) {
      this.roleCache.set(roleName, result.data.id)
    }

    return result.data
  }

  async getUserRoles(idpUserId: string): Promise<ILogtoRole[]> {
    this.logger.debug(`Fetching roles for user ${idpUserId}`)
    return this.fetchAllPages<ILogtoRole>(`/api/users/${idpUserId}/roles`)
  }

  async assignRoleToUser(idpUserId: string, roleName: string, scopes?: string[]): Promise<void> {
    this.logger.info(`Assigning role ${roleName} to user ${idpUserId}`)

    let role = await this.getRoleByName(roleName)

    if (!role) {
      this.logger.info(`Role ${roleName} not found, creating it`)
      role = await this.createRole(roleName)
    }

    if (scopes?.length) {
      await this.ensureScopesForRole(role.id, scopes)
    }

    // Check if user already has the role
    const userRoles = await this.getUserRoles(idpUserId)
    if (userRoles.some(r => r.id === role!.id)) {
      this.logger.debug(`User ${idpUserId} already has role ${roleName}`)
      return
    }

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users/${idpUserId}/roles`
    const data = { roleIds: [role.id] }

    await post(url, data, options)
    this.logger.info(`Successfully assigned role ${roleName} to user ${idpUserId}`)
  }

  async removeRoleFromUser(idpUserId: string, roleName: string): Promise<void> {
    this.logger.info(`Removing role ${roleName} from user ${idpUserId}`)

    const role = await this.getRoleByName(roleName)
    if (!role) {
      this.logger.warn(`Role ${roleName} not found in Logto, skipping removal`)
      return
    }

    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })
    const url = `${this.baseUrl}/api/users/${idpUserId}/roles/${role.id}`

    await del(url, options)
    this.logger.info(`Successfully removed role ${roleName} from user ${idpUserId}`)
  }

  // Idempotently ensures a per-dataset researcher role + scopes (incl. `Source user (<datasetId>)`) in Logto depends on dataset.type.
  async ensureDatasetRole(datasetId: string, tokenStudyCode: string, type?: string): Promise<void> {
    this.logger.info(`Ensuring dataset role for ${tokenStudyCode} (${datasetId})`)

    const roleName = `role.researcher.${tokenStudyCode}`
    let role = await this.getRoleByName(roleName)
    if (!role) {
      role = await this.createRole(roleName)
    }

    const scopeNames = datasetResearcherScopes(roleName, datasetId, type)
    try {
      await this.ensureScopesForRole(role.id, scopeNames)
    } catch (err: any) {
      const status = err?.response?.status
      const body = err?.response?.data
      const detail = body ? JSON.stringify(body) : err?.message
      throw new Error(
        `ensureScopesForRole "${scopeNames.join(', ')}" on role ${roleName} failed: ${status ?? 'no-status'} ${detail}`
      )
    }
  }

  // Best-effort removal of the per-dataset researcher role + scopes; missing entries are treated as clean.
  async removeDatasetRole(datasetId: string, tokenStudyCode: string): Promise<void> {
    this.logger.info(`Removing dataset role for ${tokenStudyCode} (${datasetId})`)

    const roleName = `role.researcher.${tokenStudyCode}`
    const options = await this.getRequestConfig('all', { resource: env.IDP_ALP_ADMIN_RESOURCE })

    const role = await this.getRoleByName(roleName)
    if (role) {
      await del(`${this.baseUrl}/api/roles/${role.id}`, options)
      this.roleCache.delete(roleName)
    } else {
      this.logger.debug(`Role ${roleName} not in Logto, skipping role delete`)
    }

    const resourceId = await this.getResourceId()
    const scopesPath = `/api/resources/${resourceId}/scopes`
    const existingScopes = await this.fetchAllPages<{ id: string; name: string }>(scopesPath)
    const scopeNames = new Set([roleName, `role.researcher.${datasetId}`, sourceUserScopeName(datasetId)])

    for (const scope of existingScopes.filter(s => scopeNames.has(s.name))) {
      await del(`${this.baseUrl}${scopesPath}/${scope.id}`, options)
    }
  }
}
