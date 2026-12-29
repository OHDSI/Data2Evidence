import { BeforeInsert, Column, Entity, OneToMany, OneToOne, PrimaryColumn } from 'npm:typeorm'
import { CDM_SCHEMA_OPTION } from '../../common/const.ts'
import { Audit } from '../../common/entity/audit.entity.ts'
import { type CdmSchemaOption, type DatabaseDialect } from '../../types.d.ts'
import { DatasetAttribute, DatasetDashboard, DatasetDetail, DatasetTag } from '../entity/index.ts'

// Convert a UUID into a valid SQL/DuckDB identifier:
//   * hyphens -> underscores
//   * leading digit -> underscore prefix
export function sanitizeIdForCacheId(id: string): string {
  const cleaned = id.replace(/-/g, '_')
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned
}

// A dataset row of this type is queried straight against its source database: the cache
// for a `source` dataset is built on its *child* cache dataset (see createDatasetSnapshot),
// never on the source row itself, so the source row must not name a cache catalog.
export const SOURCE_DATASET_TYPE = 'source'

// Dataset types registered as an OHDSI WebAPI source. HANA datasets are read by WebAPI
// through trex's `<databaseCode>__srcdb` attach, so they qualify without a webapi transform.
export const WEBAPI_SOURCE_DATASET_TYPES: readonly string[] = ['webapi', 'hana__omop']

type DatasetTypeInfo = { type?: string | null }

// A data mart is an `omop` row cut from a `webapi` dataset. It is registered as its own
// WebAPI source, but its cache is built by the data-mart flow, never by a WebAPI sync.
// `parent` is the row named by the data mart's source_dataset_id, or null when there is none.
export function isWebApiDatamart(dataset: DatasetTypeInfo, parent?: DatasetTypeInfo | null): boolean {
  return dataset.type === 'omop' && parent?.type === 'webapi'
}

// Pass the parent row for a dataset that has a source_dataset_id: without it a data mart
// reads as not owning a source.
export function ownsWebApiSource(
  dataset: DatasetTypeInfo & { fhirDatasetId?: string | null },
  parent?: DatasetTypeInfo | null
): boolean {
  if (dataset.fhirDatasetId || !dataset.type) return false
  return WEBAPI_SOURCE_DATASET_TYPES.includes(dataset.type) || isWebApiDatamart(dataset, parent)
}

export interface CacheIdInput {
  dialect?: string | null
  type?: string | null
  id?: string | null
  databaseCode?: string | null
  schemaOption?: string | null
}

// Single source of truth for a dataset's default cache_id. Every write path that persists
// or transmits a cache_id must go through this, otherwise the value stored in the DB and
// the value handed to trex /attach can drift.
//
// The two databaseCode branches are deliberately separate — they hold for different
// reasons and neither subsumes the other:
//   * dialect === 'hana'  — HANA is queried directly; no DuckDB cache exists for ANY HANA
//     dataset regardless of type (this is the only branch covering hana + type 'webapi').
//   * type === 'source'   — the source row's cache lives on its child cache dataset, so on
//     any dialect a source row pointing at sanitizeIdForCacheId(id) names a catalog nobody
//     builds. Consumers resolve `cacheId ?? databaseCode`, so a bogus non-null value
//     suppresses the fallback and queries hit a missing catalog. See issue #2877.
export function resolveCacheId(dataset: CacheIdInput): string | null {
  if (dataset.schemaOption === CDM_SCHEMA_OPTION.NO_CDM) return null
  if (dataset.dialect === 'hana') return dataset.databaseCode ?? null
  if (dataset.type === SOURCE_DATASET_TYPE) return dataset.databaseCode ?? null
  if (dataset.id) return sanitizeIdForCacheId(dataset.id)
  return dataset.databaseCode ?? null
}

@Entity('dataset')
export class Dataset extends Audit {
  @PrimaryColumn({ type: 'uuid' })
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @Column({ name: 'visibility_status', default: 'HIDDEN' })
  visibilityStatus: string

  @Column({ name: 'schema_option', type: 'varchar' })
  schemaOption: CdmSchemaOption

  @Column({
    name: 'dialect',
    type: 'varchar',
    nullable: true,
  })
  dialect: DatabaseDialect | null

  @Column({ name: 'database_code', type: 'varchar', nullable: true })
  databaseCode: string | null

  @Column({ name: 'cache_id', type: 'varchar', nullable: true })
  cacheId: string | null

  @Column({ name: 'schema_name', nullable: true })
  schemaName: string

  @Column({ name: 'vocab_schema_name', nullable: true })
  vocabSchemaName: string

  @Column({ name: 'result_schema_name', type: 'varchar', nullable: true })
  resultsSchemaName: string | null

  @Column({ name: 'flow_parameters', type: 'jsonb', nullable: true })
  flowParameters: Record<string, unknown> | null

  @Column({ name: 'token_dataset_code', unique: true })
  tokenDatasetCode: string

  @Column({ nullable: true })
  type: string

  @Column({ name: 'data_model', nullable: true })
  dataModel: string

  @Column({ name: 'plugin', nullable: true })
  plugin: string

  @Column({ name: 'source_dataset_id', type: 'uuid', nullable: true })
  sourceDatasetId: string

  @Column({ name: 'pa_config_id', type: 'uuid', nullable: true })
  paConfigId: string

  @Column({ name: 'fhir_dataset_id', type: 'uuid', nullable: true })
  fhirDatasetId: string

  @OneToOne(() => DatasetDetail, datasetDetail => datasetDetail.dataset)
  datasetDetail: DatasetDetail

  @OneToMany(() => DatasetAttribute, DatasetAttribute => DatasetAttribute.dataset)
  attributes: DatasetAttribute[]

  @OneToMany(() => DatasetTag, datasetTag => datasetTag.dataset)
  tags: DatasetTag[]

  @OneToMany(() => DatasetDashboard, datasetDashboard => datasetDashboard.dataset)
  dashboards: DatasetDashboard[]

  @BeforeInsert()
  applyCacheIdDefault() {
    if (this.cacheId != null) return
    this.cacheId = resolveCacheId(this)
  }
}
