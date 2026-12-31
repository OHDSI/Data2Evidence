import { apiFetch } from './client'

export interface StudyDetail {
  name: string
  description: string
  showRequestAccess: boolean
}

export interface StudyAttributeConfig {
  name: string
  dataType: string
  isDisplayed: string
}

export interface StudyAttribute {
  id: number
  attributeId: string
  value: string
  studyId: string
  attributeConfig: StudyAttributeConfig
}

export interface Dataset {
  id: string
  tokenStudyCode?: string
  studyDetail?: StudyDetail
  attributes?: StudyAttribute[]
}

export function getDataset(sourceKey: string, token: string | null): Promise<Dataset> {
  return apiFetch<Dataset>(`/system-portal/dataset?datasetId=${encodeURIComponent(sourceKey)}`, { token })
}

// --- Catalog (overview) additions -------------------------------------------
// The list/catalog screen needs richer fields than the single-dataset detail
// call above. These are additive and do not affect getDataset / the detail page.

export interface DatasetAttribute {
  attributeId: string
  value: string
}

export interface DatasetListItem {
  id: string
  schemaOption?: string | null
  type: string | null
  // The portal returns fhirDatasetId under this name.
  fhirStudyId?: string | null
  visibilityStatus: string
  dataModel: string | null
  studyDetail?: {
    name?: string
    summary?: string
    description?: string
    showRequestAccess?: boolean
  }
  attributes?: DatasetAttribute[]
}

// No CDM datasets can have a null type, so use the explicit schema option.
export function isNoCdmDataset(d: DatasetListItem): boolean {
  return d.schemaOption === 'no_cdm'
}

// Mirrors the portal's ownsWebApiSource: dataset types the portal registers as
// their own OHDSI WebAPI source, unless the dataset is FHIR-backed.
const WEBAPI_SOURCE_DATASET_TYPES = ['webapi', 'hana__omop', 'webapi_datamart']

function isWebApiSourceDataset(d: DatasetListItem): boolean {
  return !d.fhirStudyId && WEBAPI_SOURCE_DATASET_TYPES.includes(d.type ?? '')
}

// The Data Sources overview shows datasets that are their own WebAPI source,
// HANA datasets and No CDM datasets — not source/fhir/study/etc.
export function isOverviewDataset(d: DatasetListItem): boolean {
  return isWebApiSourceDataset(d) || (d.type?.startsWith('hana') ?? false) || isNoCdmDataset(d)
}

function onlyOverviewDatasets(list: DatasetListItem[]): DatasetListItem[] {
  return Array.isArray(list) ? list.filter(isOverviewDataset) : []
}

export async function getDatasetList(token: string | null): Promise<DatasetListItem[]> {
  return onlyOverviewDatasets(await apiFetch<DatasetListItem[]>('/system-portal/dataset/list?role=researcher', { token }))
}

export async function getPublicDatasetList(): Promise<DatasetListItem[]> {
  return onlyOverviewDatasets(await apiFetch<DatasetListItem[]>('/system-portal/dataset/public/list', { token: null }))
}

// Ids of all public datasets — used to flag which researcher-list datasets are
// public (the researcher list omits visibilityStatus). Unlike the list above we
// do NOT filter by type: the public endpoint doesn't return `type`, and we only
// need the ids for cross-referencing.
export async function getPublicDatasetIds(): Promise<string[]> {
  const list = await apiFetch<DatasetListItem[]>('/system-portal/dataset/public/list', { token: null })
  return Array.isArray(list) ? list.map(d => d.id) : []
}

export interface PublicConfigValue {
  type?: string
  value?: string | null
}

// Admin-configurable banner. These are the same PUBLIC endpoints the d2e portal
// uses (getPublicHeaderImage / getPublicOverviewDescription) — served without
// auth, returning { type, value }. `value` is null until an admin sets it.
export function getPublicHeaderImage(): Promise<PublicConfigValue> {
  return apiFetch<PublicConfigValue>('/system-portal/config/public/header-image', { token: null })
}

export function getPublicOverviewDescription(): Promise<PublicConfigValue> {
  return apiFetch<PublicConfigValue>('/system-portal/config/public/overview-description', { token: null })
}

export interface FooterLink {
  show: boolean
  text: string
  url: string
}

// Admin-set footer links (Setup > Platform content), stored as a JSON array.
// Read via public/types because that route is already token-free in trex.
// Returns null when the admin has never saved the setting.
export async function getPublicFooterLinks(): Promise<FooterLink[] | null> {
  const types = encodeURIComponent(JSON.stringify(['custom-footer-links']))
  const configs = await apiFetch<Record<string, string>>(`/system-portal/config/public/types?types=${types}`, {
    token: null,
  })
  const raw = configs?.['custom-footer-links']
  if (!raw) return null
  const parsed = JSON.parse(raw)
  if (!Array.isArray(parsed)) return []
  if (!parsed.every(isFooterLink)) throw new Error('Malformed custom-footer-links config')
  return parsed
}

function isFooterLink(link: unknown): link is FooterLink {
  const { show, text, url } = (link ?? {}) as Partial<Record<keyof FooterLink, unknown>>
  return typeof show === 'boolean' && typeof text === 'string' && typeof url === 'string'
}

// --- Resources (files attached to a dataset) --------------------------------

export interface DatasetResource {
  name: string
  size: string
  type: string
}

export async function getResources(datasetId: string, token: string | null): Promise<DatasetResource[]> {
  const response = await apiFetch<{ resources?: DatasetResource[] }>(
    `/system-portal/dataset/resource/list?datasetId=${encodeURIComponent(datasetId)}`,
    { token },
  )
  return response.resources ?? []
}

export interface ResourceDownload {
  data: string
  contentType: string
}

// The backend returns a JSON envelope (base64 data + contentType), not a raw
// binary stream — see plugins/ui/apps/portal/src/utils/downloadResource.ts,
// which this mirrors.
export function downloadResource(datasetId: string, filename: string, token: string | null): Promise<ResourceDownload> {
  return apiFetch<ResourceDownload>(
    `/system-portal/dataset/resource/${encodeURIComponent(filename)}/download?datasetId=${encodeURIComponent(datasetId)}`,
    { token },
  )
}
