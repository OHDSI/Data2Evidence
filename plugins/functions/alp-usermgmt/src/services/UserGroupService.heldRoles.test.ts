/**
 * Run: deno test --allow-env --no-check src/services/UserGroupService.heldRoles.test.ts
 */
import { assertEquals } from '@std/assert'

Deno.env.set('USER_MGMT__IDP_SUBJECT_PROP', 'sub')

const { Container } = await import('typedi')
const { env } = await import('../env.ts')
const { CONTAINER_KEY, ROLES } = await import('../const.ts')
const { UserGroupService } = await import('./UserGroupService.ts')

Container.set(CONTAINER_KEY.CURRENT_USER, { userId: 'admin-1', idpUserId: 'idp-admin-1' })

const USER_ID = 'db-user-1'
const IDP_USER_ID = 'idp-user-1'
const GROUP_ID = 'group-1'

const make = (opts: { member: boolean; role?: string; studyId?: string }) => {
  const logtoAssigns: { role: string; scopes: string[] }[] = []
  const trexAssigns: string[][] = []
  const added: string[] = []

  const portalAPI = {
    getDatasets: () => Promise.resolve([{ id: 'ds-1', tokenStudyCode: 'demo', type: 'omop' }])
  }
  const userGroupRepo = {
    getOne: () => Promise.resolve(opts.member ? { id: 'ug-1' } : undefined),
    create: () => {
      added.push(GROUP_ID)
      return Promise.resolve({})
    }
  }
  const groupService = {
    getGroup: () => Promise.resolve({ id: GROUP_ID, role: opts.role ?? ROLES.ALP_SYSTEM_ADMIN, studyId: opts.studyId })
  }
  const userService = {
    getUser: () => Promise.resolve({ id: USER_ID, idpUserId: IDP_USER_ID }),
    touchAuthzChangedAt: () => Promise.resolve()
  }
  const logtoAPI = {
    assignRoleToUser: (_user: string, role: string, scopes: string[]) => {
      logtoAssigns.push({ role, scopes })
      return Promise.resolve()
    }
  }
  const trexIdpAPI = {
    assignRolesToUser: (_user: string, names: string[]) => {
      trexAssigns.push(names)
      return Promise.resolve()
    }
  }

  const service = new (UserGroupService as any)(portalAPI, userGroupRepo, groupService, userService, logtoAPI, trexIdpAPI)
  return { service, logtoAssigns, trexAssigns, added }
}

const withRoleStore = async (store: string, fn: () => Promise<void>) => {
  const previous = env.IDP_ROLE_STORE
  env.IDP_ROLE_STORE = store
  try {
    await fn()
  } finally {
    env.IDP_ROLE_STORE = previous
  }
}

const register = (service: any, heldRoles?: string[]) =>
  service.registerUserToGroup(USER_ID, GROUP_ID, undefined, { skipUserValidation: true, skipAuthzStamp: true, heldRoles })

Deno.test('an existing membership whose roles the token already carries is not re-synced to Logto', async () => {
  await withRoleStore('logto', async () => {
    const { service, logtoAssigns } = make({ member: true })
    await register(service, ['role.systemadmin', 'admin'])
    assertEquals(logtoAssigns, [])
  })
})

Deno.test('an existing membership is re-synced when the token lacks one of its role names', async () => {
  await withRoleStore('logto', async () => {
    const { service, logtoAssigns } = make({ member: true })
    await register(service, ['role.systemadmin'])
    assertEquals(logtoAssigns.map(a => a.role), ['role.systemadmin'])
  })
})

Deno.test('a researcher membership is skipped only when every expanded name is held', async () => {
  await withRoleStore('logto', async () => {
    const held = [
      'role.researcher.demo',
      'role.researcher.ds-1',
      'cohort reader',
      'cohort creator',
      'concept set creator'
    ]
    const skipped = make({ member: true, role: ROLES.STUDY_RESEARCHER, studyId: 'ds-1' })
    await register(skipped.service, held)
    assertEquals(skipped.logtoAssigns, [])

    const synced = make({ member: true, role: ROLES.STUDY_RESEARCHER, studyId: 'ds-1' })
    await register(synced.service, held.filter(name => name !== 'cohort creator'))
    assertEquals(synced.logtoAssigns.map(a => a.role), ['role.researcher.demo'])
  })
})

Deno.test('a new membership is always synced, even when the token already carries the role', async () => {
  await withRoleStore('logto', async () => {
    const { service, logtoAssigns, added } = make({ member: false })
    await register(service, ['role.systemadmin', 'admin'])
    assertEquals(added, [GROUP_ID])
    assertEquals(logtoAssigns.map(a => a.role), ['role.systemadmin'])
  })
})

Deno.test('without held roles an existing membership is still reconciled', async () => {
  await withRoleStore('logto', async () => {
    const { service, logtoAssigns } = make({ member: true })
    await register(service)
    assertEquals(logtoAssigns.map(a => a.role), ['role.systemadmin'])
  })
})

Deno.test('the trex role store skips held roles the same way', async () => {
  await withRoleStore('trex', async () => {
    const skipped = make({ member: true })
    await register(skipped.service, ['role.systemadmin', 'admin'])
    assertEquals(skipped.trexAssigns, [])

    const synced = make({ member: true })
    await register(synced.service, ['role.systemadmin'])
    assertEquals(synced.trexAssigns, [['role.systemadmin', 'admin']])
  })
})
