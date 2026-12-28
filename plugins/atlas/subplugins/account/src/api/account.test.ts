import { afterEach, describe, expect, it, vi } from 'vitest'
import { changeMyPassword, deleteMe, getEnabledLegalTexts, getMe, getPortalAccess } from './account'
import { ApiError } from './client'

function mockFetch(status: number, body?: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(body === undefined ? '' : JSON.stringify(body), { status }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('account API', () => {
  it('reads the signed-in user with the token', async () => {
    const fetchMock = mockFetch(200, { id: 'u1', username: 'admin' })
    await expect(getMe('tok')).resolves.toEqual({ id: 'u1', username: 'admin' })
    expect(fetchMock).toHaveBeenCalledWith('/d2e/usermgmt/api/me', expect.objectContaining({
      method: 'GET',
      headers: { Authorization: 'Bearer tok' },
    }))
  })

  it('gives the portals by the same roles as the portal', async () => {
    mockFetch(200, { alp_role_user_admin: true })
    await expect(getPortalAccess('idp-1', 'tok')).resolves.toEqual(['admin', 'etl'])
    mockFetch(200, { alp_role_etl_mapping_contributor: true })
    await expect(getPortalAccess('idp-1', 'tok')).resolves.toEqual(['etl'])
    mockFetch(200, { alp_role_study_researcher: ['d1'] })
    await expect(getPortalAccess('idp-1', 'tok')).resolves.toEqual(['atlas'])
    mockFetch(200, { alp_role_tenant_viewer: ['t1'], alp_role_system_admin: true })
    await expect(getPortalAccess('idp-1', 'tok')).resolves.toEqual(['atlas', 'admin', 'etl'])
    mockFetch(200, { alp_role_study_researcher: [] })
    await expect(getPortalAccess('idp-1', 'tok')).resolves.toEqual([])
  })

  it('changes the password', async () => {
    const fetchMock = mockFetch(200, {})
    await changeMyPassword('old', 'newpassword', 'tok')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/d2e/usermgmt/api/me/password')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ oldPassword: 'old', password: 'newpassword' })
  })

  it('deletes the account and accepts an empty response', async () => {
    const fetchMock = mockFetch(200)
    await deleteMe('tok')
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
  })

  it('surfaces the server message on failure', async () => {
    mockFetch(400, { message: 'Old password is wrong' })
    await expect(changeMyPassword('x', 'yyyyyyyy', 'tok')).rejects.toMatchObject({
      status: 400,
      serverMessage: 'Old password is wrong',
    } satisfies Partial<ApiError>)
  })

  it('returns only the legal texts whose display flag is on, in menu order', async () => {
    const fetchMock = mockFetch(200, {
      'terms-of-use': 'Terms',
      'terms-of-use-display': '1',
      'privacy-policy': 'Privacy',
      'privacy-policy-display': '0',
      'imprint-display': '1',
    })
    await expect(getEnabledLegalTexts()).resolves.toEqual([
      { section: 'terms-of-use', content: 'Terms' },
      { section: 'imprint', content: '' },
    ])
    const url = decodeURIComponent(fetchMock.mock.calls[0][0])
    expect(url).toContain('/d2e/system-portal/config/public/types?types=')
    expect(url).toContain('"privacy-policy-display"')
  })
})
