import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  fetchResearcherSources, resolveAccess, toCardVM, sortCards, filterCards, useDataSourceCatalog,
  type DataSourceCardVM,
} from './useDataSourceCatalog'
import type { DatasetListItem } from '../api/systemPortal'
import * as systemPortal from '../api/systemPortal'
import * as userMgmt from '../api/userMgmt'
import * as jwt from '../utils/jwt'

function flushPromises() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

const base: DatasetListItem = {
  id: 'a', type: 'dataset', visibilityStatus: 'PUBLIC', dataModel: 'OMOP',
  studyDetail: { name: 'EHR', summary: 'desc', showRequestAccess: true },
  attributes: [
    { attributeId: 'patient_count', value: '1223234' },
    { attributeId: 'created_date', value: '2026-06-18' },
    { attributeId: 'version', value: 'omop5-2' },
  ],
}

describe('resolveAccess', () => {
  it('approved when the dataset id is a researcher study', () => {
    expect(resolveAccess(base, new Set(['a']), new Set(), true)).toBe('approved')
  })
  it('pending when a request is pending', () => {
    expect(resolveAccess({ ...base, id: 'b' }, new Set(), new Set(['b']), true)).toBe('pending')
  })
  it('no-access when requestable', () => {
    expect(resolveAccess({ ...base, id: 'c' }, new Set(), new Set(), true)).toBe('no-access')
  })
  it('restricted when not requestable', () => {
    expect(resolveAccess({ ...base, id: 'c', studyDetail: { showRequestAccess: false } }, new Set(), new Set(), true)).toBe('restricted')
  })
  it('anonymous is always no-access', () => {
    expect(resolveAccess(base, new Set(['a']), new Set(['a']), false)).toBe('no-access')
  })
})

describe('toCardVM', () => {
  it('maps attributes, formats date + count, sets public flag', () => {
    const vm = toCardVM(base, 'approved')
    expect(vm.name).toBe('EHR')
    expect(vm.description).toBe('desc')
    expect(vm.subjectCount).toBe('1,223,234')
    expect(vm.publishedDate).toBe('Jun 18, 2026')
    expect(vm.sourceType).toBe('OMOP')
    expect(vm.version).toBe('omop5-2')
    expect(vm.isPublic).toBe(true)
    expect(vm.access).toBe('approved')
    expect(vm.canViewReports).toBe(true)
    expect(vm.canViewDataQuality).toBe(true)
  })

  it.each(['pending', 'no-access', 'restricted'] as const)('hides reports for %s access', access => {
    expect(toCardVM(base, access)).toMatchObject({ canViewReports: false, canViewDataQuality: false })
  })

  it('offers only data quality for approved No CDM datasets', () => {
    const noCdm = { ...base, type: null, dataModel: null, schemaOption: 'no_cdm' }
    expect(systemPortal.isOverviewDataset(noCdm)).toBe(true)
    expect(toCardVM(noCdm, 'approved')).toMatchObject({ access: 'approved', canViewReports: false, canViewDataQuality: true })
  })

  it('offers reports for No CDM datasets once WebAPI has their uploaded results', () => {
    const noCdm = { ...base, type: null, dataModel: null, schemaOption: 'no_cdm' }
    expect(toCardVM(noCdm, 'approved', true, new Set(['a'])).canViewReports).toBe(true)
    expect(toCardVM(noCdm, 'pending', true, new Set(['a'])).canViewReports).toBe(false)
  })
})

it('does not infer No CDM from a missing type or an unrelated source type', () => {
  expect(systemPortal.isOverviewDataset({ ...base, type: null })).toBe(false)
  expect(systemPortal.isOverviewDataset({ ...base, type: 'source' })).toBe(false)
})

describe('sortCards / filterCards', () => {
  const mk = (id: string, name: string, access: DataSourceCardVM['access']) => ({ id, name, access } as DataSourceCardVM)
  it('access order: approved, pending, no-access, restricted, then name', () => {
    const out = sortCards([mk('1', 'Z', 'no-access'), mk('2', 'A', 'approved'), mk('3', 'B', 'pending'), mk('4', 'C', 'restricted')], 'access')
    expect(out.map(x => x.id)).toEqual(['2', '3', '1', '4'])
  })
  it('name-asc / name-desc', () => {
    const list = [mk('1', 'Beta', 'approved'), mk('2', 'alpha', 'approved')]
    expect(sortCards(list, 'name-asc').map(x => x.name)).toEqual(['alpha', 'Beta'])
    expect(sortCards(list, 'name-desc').map(x => x.name)).toEqual(['Beta', 'alpha'])
  })
  it('filters by name or description, case-insensitive', () => {
    const list = [
      { id: '1', name: 'EHR Primary', description: 'cardiology' } as DataSourceCardVM,
      { id: '2', name: 'MIMIC', description: 'icu notes' } as DataSourceCardVM,
    ]
    expect(filterCards(list, 'ehr').map(x => x.id)).toEqual(['1'])
    expect(filterCards(list, 'ICU').map(x => x.id)).toEqual(['2'])
    expect(filterCards(list, '').map(x => x.id)).toEqual(['1', '2'])
  })
})

describe('fetchResearcherSources', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(systemPortal, 'getPublicDatasetIds').mockResolvedValue([])
    vi.spyOn(userMgmt, 'getUserGroupList').mockResolvedValue({ userId: 'u1', alp_role_study_researcher: ['a', 'n'] })
    vi.spyOn(userMgmt, 'getMyStudyAccessRequests').mockResolvedValue([])
  })
  const noCdm = { ...base, id: 'n', type: null, schemaOption: 'no_cdm' }
  const reports = async () => (await fetchResearcherSources('tok', 'idp')).filter(s => s.canViewReports).map(s => s.id)

  it('asks WebAPI for reports only when there is a No CDM dataset', async () => {
    const keys = vi.spyOn(systemPortal, 'getReportSourceKeys').mockResolvedValue(new Set(['n']))
    const list = vi.spyOn(systemPortal, 'getDatasetList').mockResolvedValue([base])
    expect(await reports()).toEqual(['a'])
    expect(keys).not.toHaveBeenCalled()
    list.mockResolvedValue([base, noCdm])
    expect(await reports()).toEqual(['a', 'n'])
  })

  it('gives a No CDM dataset a WebAPI source only once results were uploaded', async () => {
    const keys = vi.spyOn(systemPortal, 'getReportSourceKeys').mockResolvedValue(new Set(['n']))
    vi.spyOn(systemPortal, 'getDatasetList').mockResolvedValue([noCdm])
    expect((await fetchResearcherSources('tok', 'idp'))[0].hasWebApiSource).toBe(true)
    keys.mockResolvedValue(new Set())
    expect((await fetchResearcherSources('tok', 'idp'))[0].hasWebApiSource).toBe(false)
  })

  it('offers reports for hana__non_omop only once results were uploaded', async () => {
    const keys = vi.spyOn(systemPortal, 'getReportSourceKeys').mockResolvedValue(new Set())
    vi.spyOn(systemPortal, 'getDatasetList').mockResolvedValue([{ ...base, type: 'hana__non_omop' }])
    expect((await fetchResearcherSources('tok', 'idp'))[0]).toMatchObject({ canViewReports: false, hasWebApiSource: false, canViewDataQuality: true })
    keys.mockResolvedValue(new Set(['a']))
    expect((await fetchResearcherSources('tok', 'idp'))[0]).toMatchObject({ canViewReports: true, hasWebApiSource: true })
  })

  it('still lists the data sources when WebAPI does not answer', async () => {
    vi.spyOn(systemPortal, 'getReportSourceKeys').mockRejectedValue(new Error('down'))
    vi.spyOn(systemPortal, 'getDatasetList').mockResolvedValue([base, noCdm])
    expect(await reports()).toEqual(['a'])
  })
})

describe('useDataSourceCatalog', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('logged-in: loads researcher list, resolves access, default sort=access', async () => {
    vi.spyOn(jwt, 'getIdpUserId').mockReturnValue('idp-1')
    vi.spyOn(systemPortal, 'getPublicHeaderImage').mockResolvedValue({ type: 'header-image', value: null })
    vi.spyOn(systemPortal, 'getPublicOverviewDescription').mockResolvedValue({ type: 'overview-description', value: 'desc' })
    vi.spyOn(systemPortal, 'getDatasetList').mockResolvedValue([
      base,
      { ...base, id: 'b', studyDetail: { name: 'Beta', showRequestAccess: true } },
    ])
    vi.spyOn(userMgmt, 'getUserGroupList').mockResolvedValue({ userId: 'u1', alp_role_study_researcher: ['a'] })
    vi.spyOn(userMgmt, 'getMyStudyAccessRequests').mockResolvedValue([])

    const cat = useDataSourceCatalog(() => 'tok')
    await flushPromises()

    expect(cat.sortMode.value).toBe('access')
    expect(cat.sources.value.find(s => s.id === 'a')!.access).toBe('approved')
    expect(cat.visible.value[0].access).toBe('approved')
  })

  it('anonymous: uses public list, no researcher/pending calls, default sort=name-asc', async () => {
    vi.spyOn(jwt, 'getIdpUserId').mockReturnValue(null)
    vi.spyOn(systemPortal, 'getPublicHeaderImage').mockResolvedValue({ type: 'header-image', value: null })
    vi.spyOn(systemPortal, 'getPublicOverviewDescription').mockResolvedValue({ type: 'overview-description', value: 'desc' })
    const pub = vi.spyOn(systemPortal, 'getPublicDatasetList').mockResolvedValue([base])
    const grp = vi.spyOn(userMgmt, 'getUserGroupList')

    const cat = useDataSourceCatalog(() => null)
    await flushPromises()

    expect(pub).toHaveBeenCalled()
    expect(grp).not.toHaveBeenCalled()
    expect(cat.sortMode.value).toBe('name-asc')
    expect(cat.sources.value[0].access).toBe('no-access')
  })

  it('never exposes the default banner before the admin config arrives, and reuses it on remount', async () => {
    vi.resetModules()
    const sp = await import('../api/systemPortal')
    const j = await import('../utils/jwt')
    const { useDataSourceCatalog: fresh } = await import('./useDataSourceCatalog')
    vi.spyOn(j, 'getIdpUserId').mockReturnValue(null)
    vi.spyOn(sp, 'getPublicDatasetList').mockResolvedValue([])
    vi.spyOn(sp, 'getPublicHeaderImage').mockResolvedValue({ type: 'header-image', value: '/custom.svg' })
    vi.spyOn(sp, 'getPublicOverviewDescription').mockResolvedValue({ type: 'overview-description', value: 'Full tagline' })

    const first = fresh(() => null)
    expect(first.banner.value).toBeNull()
    await flushPromises()
    expect(first.banner.value).toEqual({ title: 'Data2Evidence', description: 'Full tagline', logoUrl: '/custom.svg' })

    const second = fresh(() => null)
    expect(second.banner.value).toEqual(first.banner.value)
  })
})
