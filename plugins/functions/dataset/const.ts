import type { AlpRoleType } from './types.d.ts'

export const ROLES: AlpRoleType = {
  ALP_USER_ADMIN: 'ALP_USER_ADMIN',
  ALP_SYSTEM_ADMIN: 'ALP_SYSTEM_ADMIN',
  ALP_DASHBOARD_VIEWER: 'ALP_DASHBOARD_VIEWER',
  TENANT_VIEWER: 'TENANT_VIEWER',
  STUDY_RESEARCHER: 'RESEARCHER',
  VALIDATE_TOKEN_ROLE: 'VALIDATE_TOKEN',
  ADMIN_DATA_READER_ROLE: 'ADMIN_DATA_READER',
  BI_DATA_READER_ROLE: 'BI_DATA_READER',
  ALP_ADMIN: 'ALP_ADMIN',
  ALP_OWNER: 'ALP_OWNER'
}

export const CDMSchemaTypes = {
  CreateCDM: 'create_cdm',
  NoCDM: 'no_cdm',
  CustomCDM: 'custom_cdm',
  ExistingCDM: 'existing_cdm',
  FHIR: 'fhir'
}

// Same answer as analytics-svc gives for a dataset without a CDM.
export const DATASET_HAS_NO_CDM = {
  status: 400,
  code: 'DATASET_HAS_NO_CDM',
  message: 'This dataset has no CDM.'
}

export enum DbDialect {
  Postgres = "postgres",
  Hana = "hana",
  Duckdb = "duckdb",
  Snowflake = "snowflake",
}

export enum SourceDatasetType {
  SOURCE = 'source',
  FHIR = 'fhir'
}

export enum CacheDatasetType {
  OMOP = 'omop',
  STUDY = 'study',
  HANA__OMOP = 'hana__omop',
  HANA__NON_OMOP = 'hana__non_omop',
  NON_OMOP = 'non_omop'
}

export const NON_WEBAPI_DATASET_TYPES: string[] = [
  SourceDatasetType.FHIR,
  CacheDatasetType.HANA__OMOP,
  CacheDatasetType.HANA__NON_OMOP
]
