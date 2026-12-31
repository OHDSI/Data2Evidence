// The database the suite runs against, selected by E2E_DB_DIALECT (default postgres).
export type TargetName = 'postgres' | 'hana'

export interface Target {
  name: TargetName
  /** Display name of the demo dataset. */
  datasetName: string
  /** Database code of the demo dataset. */
  databaseCode: string
  /** CDW (data model) config used by the demo dataset. */
  dataModelConfigName: string
  /** Patient Analytics config used by the demo dataset. */
  paConfigName: string
  /** Flow plugin that loads or describes the demo CDM. */
  cdmPlugin: string
  /** OMOP CDM version of the demo dataset. */
  cdmVersion: string
  /** "Data source type" shown on the dataset card. */
  dataSourceType: string
  /** "Management mode" shown in the Add data source dialog; null when the dialog hides the field. */
  managementMode: string | null
  /** Whether the demo dataset offers "Create data mart"; data marts cannot be made from HANA. */
  canCreateDataMart: boolean
}

const TARGETS: Record<TargetName, Target> = {
  postgres: {
    name: 'postgres',
    datasetName: 'Demo dataset',
    databaseCode: 'demo_database',
    dataModelConfigName: 'OMOP_DM',
    paConfigName: 'OMOP',
    cdmPlugin: 'omop_cdm_plugin',
    cdmVersion: '5.4',
    dataSourceType: 'omop5-4',
    managementMode: 'WebAPI - managed',
    canCreateDataMart: true
  },
  hana: {
    name: 'hana',
    datasetName: 'Demo dataset',
    databaseCode: 'demo_database_hana',
    dataModelConfigName: 'OMOP_HANA_DM',
    paConfigName: 'OMOP_HANA',
    cdmPlugin: 'hana_load_plugin',
    cdmVersion: '5.3',
    dataSourceType: 'omop5-3',
    managementMode: null,
    canCreateDataMart: false
  }
}

export function resolveTargetName(value: string | undefined = process.env.E2E_DB_DIALECT): TargetName {
  const name = value || 'postgres'
  if (name !== 'postgres' && name !== 'hana') {
    throw new Error(`E2E_DB_DIALECT must be "postgres" or "hana", got "${name}"`)
  }
  return name
}

export const target: Target = TARGETS[resolveTargetName()]
