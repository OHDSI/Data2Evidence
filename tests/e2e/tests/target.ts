// The database the suite runs against, selected by E2E_DB_DIALECT (default postgres).
export type TargetName = 'postgres' | 'hana'

export interface Target {
  name: TargetName
  /** Display name of the demo dataset. */
  datasetName: string
  /** Database code of the demo dataset. */
  databaseCode: string
  /** Label of the demo database in database dropdowns: `<code>-<dialect>`. */
  databaseOptionLabel: string
  /** CDW (data model) config used by the demo dataset. */
  dataModelConfigName: string
  /** Patient Analytics config used by the demo dataset. */
  paConfigName: string
  /** Flow plugin that loads or describes the demo CDM. */
  cdmPlugin: string
  cdmVersion: string
  /** "Data source type" shown on the dataset card. */
  dataSourceType: string
}

const TARGETS: Record<TargetName, Target> = {
  postgres: {
    name: 'postgres',
    datasetName: 'Demo dataset',
    databaseCode: 'demo_database',
    databaseOptionLabel: 'demo_database-postgres',
    dataModelConfigName: 'OMOP_DM',
    paConfigName: 'OMOP',
    cdmPlugin: 'omop_cdm_plugin',
    cdmVersion: '5.4',
    dataSourceType: 'omop5-4'
  },
  hana: {
    name: 'hana',
    datasetName: 'Demo dataset',
    databaseCode: 'demo_database_hana',
    databaseOptionLabel: 'demo_database_hana-hana',
    dataModelConfigName: 'OMOP_HANA_DM',
    paConfigName: 'OMOP_HANA',
    cdmPlugin: 'hana_load_plugin',
    cdmVersion: '5.3',
    dataSourceType: 'omop5-3'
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
