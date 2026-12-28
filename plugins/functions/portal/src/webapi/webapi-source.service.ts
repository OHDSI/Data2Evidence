import { Injectable } from '@danet/core'
import { createLogger } from '../logger.ts'
import { Dataset } from '../dataset/entity/index.ts'
import { DatasetDetail } from '../dataset/entity/dataset-detail.entity.ts'
import { WebApiSourceApi } from './webapi-source.api.ts'
import { IDbCredentials, IDaimonRequest, ISourceInfo, ISourceRequest } from './types.ts'
import { findRoleByName, sourceUserRoleName } from './webapi-role.util.ts'
import { JobPluginsApi } from './jobplugins.api.ts'
import { sanitizeIdForCacheId } from '../dataset/entity/dataset.entity.ts'
import { WebApiDatasetLoader } from './webapi-dataset.loader.ts'
import { env } from '../env.ts'

// Mirrors org.ohdsi.webapi.common.DBMSType. A source whose dialect is absent there throws from
// DataSourceDTOParser during WebAPI's connection check, and that exception escapes
// SourceService.checkConnectionSafe — aborting priority daimon resolution for every source, not
// just this one.
const WEBAPI_SUPPORTED_DIALECTS = new Set([
  'postgresql',
  'sql server',
  'pdw',
  'redshift',
  'oracle',
  'impala',
  'bigquery',
  'netezza',
  'hive',
  'spark',
  'snowflake',
  'synapse',
  'trexdb',
])

// trexsql's Quack endpoint inside the same container as WebAPI and the portal.
const TREXSQL_CONNECTION_STRING = 'jdbc:trexdb://127.0.0.1:9494?disable_ssl=true'

// trex attaches a HANA database as `<databaseCode>__srcdb` (TYPE hana); WebAPI writes cohort and
// results tables there, so trex must run with TREX_HANA_WRITABLE=true.
const HANA_SOURCE_CATALOG_SUFFIX = '__srcdb'

type RefreshCacheResult = { success: boolean; databaseCode: string; flowRunId?: string; error?: string }

@Injectable()
export class WebApiSourceService {
  private readonly logger = createLogger(this.constructor.name)

  // dataset id -> most recent cache flow run. In-memory only: a portal restart
  // loses it, and getCacheStatus then reports "no active job" rather than lying
  // about a build it cannot see. Callers re-trigger, which is idempotent.
  private readonly cacheFlowRuns = new Map<string, string>()
  // dataset id -> a refreshCache start that has not settled yet.
  private readonly cacheFlowStarts = new Map<string, Promise<RefreshCacheResult>>()

  constructor(
    private readonly webApiSourceApi: WebApiSourceApi,
    private readonly jobPluginsApi: JobPluginsApi,
    private readonly datasetLoader?: WebApiDatasetLoader,
  ) {}

  // Re-registers every WebAPI-managed dataset, e.g. to move existing sources onto
  // the trexsql cache after an upgrade. One dataset failing never stops the rest.
  async resyncAllSources(
    authToken?: string
  ): Promise<{ synced: string[]; failed: { id: string; error: string }[] }> {
    if (!this.datasetLoader) throw new Error('No dataset loader configured for WebAPI resync')
    const synced: string[] = []
    const failed: { id: string; error: string }[] = []
    for (const { dataset, detail, credentials } of await this.datasetLoader.listSyncTargets()) {
      try {
        if (!credentials) {
          throw new Error(`No database credentials found for ${dataset.databaseCode}`)
        }
        await this.syncSourceForDataset(dataset, detail, credentials, authToken)
        synced.push(dataset.id)
      } catch (error) {
        failed.push({ id: dataset.id, error: error instanceof Error ? error.message : String(error) })
      }
    }
    return { synced, failed }
  }

  async syncSourceForDataset(
    dataset: Dataset,
    datasetDetail: DatasetDetail,
    dbCredentials: IDbCredentials,
    authToken?: string,
    // Creation deletes the dataset when registration fails, so it turns this off to
    // avoid starting a cache build for a row that is about to be removed.
    { startCacheOnSourceError = true }: { startCacheOnSourceError?: boolean } = {}
  ): Promise<void> {
    const sourceDialect = this.mapDialect(dataset.dialect)
    const isHana = sourceDialect === 'hana'
    const usesTrexsql = this.trexsqlCatalog(dataset) !== null
    const dialect = usesTrexsql ? 'trexdb' : sourceDialect
    if (!WEBAPI_SUPPORTED_DIALECTS.has(dialect)) {
      await this.warnUnsupportedDialect(dataset.id, dialect, authToken)
      await this.startCacheBuild(dataset, isHana, authToken)
      return
    }

    // The cache build must start even when the source cannot be registered.
    let sourceError: unknown
    try {
      const trexsqlToken = usesTrexsql ? this.trexsqlToken() : undefined
      const existing = await this.webApiSourceApi.getSourceByKey(dataset.id, authToken)
      const defaultTypes = await this.findDefaultDaimonTypes(dataset, existing, authToken)
      const sourceRequest = this.buildSourceRequest(
        dataset, datasetDetail, dbCredentials, existing, defaultTypes, trexsqlToken
      )

      if (existing) {
        await this.webApiSourceApi.updateSource(existing.sourceId, sourceRequest, authToken)
      } else {
        await this.webApiSourceApi.createSource(sourceRequest, authToken)
      }
    } catch (error) {
      this.logger.error(`Failed to sync WebAPI source for dataset ${dataset.id}: ${error}`)
      sourceError = error
    }

    if (sourceError && !startCacheOnSourceError) throw sourceError
    await this.startCacheBuild(dataset, isHana, authToken)
    if (sourceError) throw sourceError
  }

  private async startCacheBuild(dataset: Dataset, isHana: boolean, authToken?: string): Promise<void> {
    if (dataset.schemaName && !isHana) {
      await this.triggerCacheCreation(dataset.id, dataset.schemaName, authToken)
    } else if (isHana) {
      this.logger.debug(
        `Skipping cache build for dataset ${dataset.id}: HANA has no DuckDB cache on any dataset type`
      )
    }
  }

  trexsqlConnection() {
    return {
      dialect: 'trexdb',
      connectionString: TREXSQL_CONNECTION_STRING,
      username: '',
      password: this.trexsqlToken(),
    }
  }

  private trexsqlToken(): string {
    if (!env.TREX__SQL_TOKEN) throw new Error('TREX__SQL_TOKEN is not set')
    return env.TREX__SQL_TOKEN
  }

  private async warnUnsupportedDialect(
    datasetId: string,
    dialect: string,
    authToken?: string
  ): Promise<void> {
    const existing = await this.webApiSourceApi.getSourceByKey(datasetId, authToken).catch(() => null)
    const suffix = existing
      ? `; existing source ${existing.sourceId} left in place and must be removed manually`
      : ''
    this.logger.warn(
      `Skipping WebAPI sync for dataset ${datasetId}: WebAPI does not support dialect '${dialect}'${suffix}`
    )
  }

  // Build the cache with the same Prefect flow every other dataset type uses.
  // jobplugins resolves the dataset and derives the cache catalog itself, so the
  // dataset id is all we send. bao's POST /trexsql/{key}/cache is no longer called
  // from d2e; it remains in trex for standalone WebAPI.
  //
  // A run still in flight for the dataset is returned instead of starting
  // another: two concurrent flows write the same cache catalog. Calls that
  // overlap before the first run id is known share that first start.
  async refreshCache(
    datasetId: string,
    _schemaName: string,
    authToken?: string
  ): Promise<RefreshCacheResult> {
    const pending = this.cacheFlowStarts.get(datasetId)
    if (pending) return pending
    const start = this.startCacheFlowRun(datasetId, authToken).finally(() =>
      this.cacheFlowStarts.delete(datasetId)
    )
    this.cacheFlowStarts.set(datasetId, start)
    return start
  }

  private async startCacheFlowRun(datasetId: string, authToken?: string): Promise<RefreshCacheResult> {
    const databaseCode = sanitizeIdForCacheId(datasetId)
    const activeRunId = await this.activeCacheFlowRun(datasetId, authToken)
    if (activeRunId) {
      this.logger.info(`Cache flow run ${activeRunId} for ${datasetId} is still in flight; not starting another`)
      return { success: true, databaseCode, flowRunId: activeRunId }
    }
    try {
      const { flowRunId } = await this.jobPluginsApi.createCacheFlowRun(datasetId, authToken)
      this.cacheFlowRuns.set(datasetId, flowRunId)
      return { success: true, databaseCode, flowRunId }
    } catch (error) {
      return { success: false, databaseCode, error: (error as Error).message }
    }
  }

  // Only a run known to be over frees the dataset for a new one. A state that
  // cannot be read may belong to a run that is still writing, so it is kept.
  private async activeCacheFlowRun(datasetId: string, authToken?: string): Promise<string | undefined> {
    const flowRunId = this.cacheFlowRuns.get(datasetId)
    if (!flowRunId) return undefined
    try {
      const { state, pruned } = await this.jobPluginsApi.getFlowRunState(flowRunId, authToken)
      if (state === 'COMPLETED' || state === 'FAILED' || pruned) return undefined
      if (state === 'UNKNOWN') {
        this.logger.warn(`Cache flow run ${flowRunId} state unreadable; treating it as still in flight`)
      }
      return flowRunId
    } catch (error) {
      this.logger.warn(`Cache flow run ${flowRunId} state unreadable; treating it as still in flight: ${error}`)
      return flowRunId
    }
  }

  // Kick off the cache build without waiting for it. waitForCacheReady below
  // exists for a consumer that needs a hot cache before proceeding, but has no
  // callers yet.
  private async triggerCacheCreation(
    datasetId: string,
    schemaName: string,
    authToken?: string
  ): Promise<void> {
    const result = await this.refreshCache(datasetId, schemaName, authToken)
    if (!result.success) {
      this.logger.warn(`Cache flow run failed to start for ${datasetId}: ${result.error}`)
    }
  }

  // Block until the cache for the given dataset is built. Currently unused — grep
  // confirms no callers — but intended for a consumer that needs a hot cache before
  // proceeding (e.g. before dispatching downstream work against the cache catalog).
  async waitForCacheReady(
    datasetId: string,
    authToken?: string,
    options: { timeoutMs?: number; pollIntervalMs?: number } = {}
  ): Promise<void> {
    const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000
    const pollIntervalMs = options.pollIntervalMs ?? 2000
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const status = await this.getCacheStatus(datasetId, authToken)
      if (status.activeJobStatus === 'FAILED') {
        throw new Error(`Cache build for ${datasetId} failed: ${status.lastJobError}`)
      }
      if (status.ready) return
      await new Promise(resolve => setTimeout(resolve, pollIntervalMs))
    }
    throw new Error(`Cache build for ${datasetId} did not become ready within ${timeoutMs}ms`)
  }

  // Snapshot the cache build state for a dataset. Callers poll this and decide when
  // it is safe to query the cache catalog.
  //
  // trexsql reports whether the cache file exists and is attached; the flow run this
  // portal started (in-memory, so lost on restart) only adds whether a build is in
  // flight or failed. If trexsql cannot be asked, a completed run stands in for it.
  // The file checked is the one refreshCache builds, not the row's cache_id, which
  // can differ (see JobPluginsApi.createCacheFlowRun).
  async getCacheStatus(datasetId: string, authToken?: string): Promise<{
    ready: boolean
    cacheExists: boolean
    cacheAttached: boolean
    lastModified: number | null
    activeJobStatus?: string | null
    lastJobError?: string | null
  }> {
    const flowRunId = this.cacheFlowRuns.get(datasetId)
    const run = flowRunId ? await this.jobPluginsApi.getFlowRunState(flowRunId, authToken) : null
    const state = run && !run.pruned ? run.state : null
    const runCompleted = state === 'COMPLETED'

    let file: { cacheExists: boolean; cacheAttached: boolean; lastModified?: number | null } | null = null
    try {
      file = await this.webApiSourceApi.getCacheFileStatus(datasetId, sanitizeIdForCacheId(datasetId), authToken)
    } catch (error) {
      this.logger.warn(`trexsql cache status unreadable for ${datasetId}: ${error}`)
    }

    const cacheExists = file ? !!file.cacheExists : runCompleted
    const cacheAttached = file ? !!file.cacheAttached : runCompleted
    const fileModified = file?.cacheExists ? file.lastModified ?? null : null
    return {
      ready: cacheExists && cacheAttached && (state === null || runCompleted),
      cacheExists,
      cacheAttached,
      lastModified: fileModified ?? (runCompleted ? run!.endTime : null),
      activeJobStatus: state,
      lastJobError: state === 'FAILED' ? `Cache flow run ${flowRunId} failed` : null,
    }
  }

  async deleteSourceForDataset(datasetId: string, authToken?: string): Promise<void> {
    try {
      const existing = await this.webApiSourceApi.getSourceByKey(datasetId, authToken)
      if (existing) {
        // Deletes the source and cascades to its source_daimon rows.
        await this.webApiSourceApi.deleteSource(existing.sourceId, authToken)
      }

      // The "Source user (<id>)" role is auto-created on source creation but is not removed by DELETE /source
      const roles = await this.webApiSourceApi.getRoles(authToken)
      const role = findRoleByName(roles, sourceUserRoleName(datasetId))
      if (role) {
        await this.webApiSourceApi.deleteRole(role.id, authToken)
      }
    } catch (error) {
      this.logger.error(`Failed to delete WebAPI source for ${datasetId}: ${error}`)
      throw error
    }
  }

  // Daimon types another source already holds the default (priority > 0) for.
  // Only asked when this sync adds a CDM or Vocabulary daimon. If the lookup
  // fails the answer is null, and new daimons go in at 0 so an admin's choice
  // is never overridden.
  private async findDefaultDaimonTypes(
    dataset: Dataset,
    existing: ISourceInfo | null,
    authToken?: string
  ): Promise<Set<string> | null> {
    const adds = (daimonType: string, schema?: string) =>
      !!schema && !existing?.daimons?.some((d) => d.daimonType === daimonType)
    if (!adds('CDM', dataset.schemaName) && !adds('Vocabulary', dataset.vocabSchemaName)) {
      return new Set()
    }
    try {
      const sources = await this.webApiSourceApi.getSources(authToken)
      return new Set(
        sources
          .filter((s) => s.sourceKey !== dataset.id)
          .flatMap((s) => s.daimons ?? [])
          .filter((d) => d.priority > 0)
          .map((d) => d.daimonType)
      )
    } catch (error) {
      this.logger.warn(`Could not read WebAPI sources to pick daimon priorities for ${dataset.id}: ${error}`)
      return null
    }
  }

  private buildSourceRequest(
    dataset: Dataset,
    detail: DatasetDetail,
    creds: IDbCredentials,
    existing: ISourceInfo | null,
    defaultTypes: Set<string> | null,
    trexsqlToken?: string
  ): ISourceRequest {
    if (trexsqlToken) {
      return {
        key: dataset.id,
        name: detail.name,
        dialect: 'trexdb',
        connectionString: TREXSQL_CONNECTION_STRING,
        username: '',
        password: trexsqlToken,
        daimons: this.buildDaimons(dataset, existing, defaultTypes),
        krbAuthMethod: 'DEFAULT',
      }
    }
    return {
      key: dataset.id,
      name: detail.name,
      dialect: this.mapDialect(dataset.dialect),
      connectionString: this.buildJdbcUrl(creds),
      username: creds.username,
      password: creds.password,
      daimons: this.buildDaimons(dataset, existing, defaultTypes),
      krbAuthMethod: 'DEFAULT',
    }
  }

  // The trexsql catalog WebAPI reads the dataset through, or null for a direct JDBC
  // source. HANA has no DuckDB cache: trex attaches the HANA database itself
  // as `<databaseCode>__srcdb`. Otherwise a cacheId equal to the
  // databaseCode (a dataset transformed from a source row) names the live source
  // connection, not a cache, so it keeps the direct JDBC source.
  private trexsqlCatalog(dataset: Dataset): string | null {
    if (this.mapDialect(dataset.dialect) === 'hana') {
      return dataset.databaseCode ? `${dataset.databaseCode}${HANA_SOURCE_CATALOG_SUFFIX}` : null
    }
    return dataset.cacheId && dataset.cacheId !== dataset.databaseCode ? dataset.cacheId : null
  }

  private mapDialect(dialect: string): string {
    const dialectMap: Record<string, string> = {
      postgres: 'postgresql',
      postgresql: 'postgresql',
      hana: 'hana',
      duckdb: 'duckdb',
    }
    const key = dialect?.toLowerCase()
    return dialectMap[key] ?? key
  }

  private buildJdbcUrl(credentials: IDbCredentials): string {
    const { host, port, database, dialect } = credentials

    switch (dialect?.toLowerCase()) {
      case 'postgres':
      case 'postgresql':
        return `jdbc:postgresql://${host}:${port}/${database}`
      case 'hana':
        return `jdbc:sap://${host}:${port}/`
      case 'bigquery':
        // Simba BigQuery JDBC URL. The database entry carries the GCP project
        // in `host` and the default dataset in `name`/`database` (see the
        // admin UI's BigQueryForm). OAuthType=3 = application default
        // credentials: auth lives with the engine (the same model the DuckDB
        // bigquery scanner uses for the TrexSQL cache build), never in the
        // URL. bao's source_dsn parser requires the `ProjectId=` key — the
        // generic `jdbc:bigquery://host:port/db` form broke the cache path.
        return `jdbc:bigquery://https://www.googleapis.com/bigquery/v2:443;` +
          `ProjectId=${host};DefaultDataset=${database};OAuthType=3;`
      default:
        this.logger.warn(`Unknown dialect ${dialect}, using generic JDBC URL`)
        return `jdbc:${dialect}://${host}:${port}/${database}`
    }
  }

  // WebAPI resolves the default (priority) source per daimon type, e.g. the
  // vocabulary Atlas searches, from source_daimon.priority, and an admin picks it
  // with set-priority, which leaves 1 on one source and 0 on the rest. Sending 1
  // on every create or re-sync would put several sources at 1 and silently move
  // that default, so:
  // - an existing daimon keeps the priority WebAPI already has;
  // - a new CDM/Vocabulary daimon becomes the default (1) only when no other
  //   source has one of that type yet, and is 0 otherwise. WebAPI's createSource
  //   stores priorities as sent, so without the 1 a fresh install has no default;
  // - a new Results daimon stays at 1: WebAPI only warms the Achilles cache for
  //   results daimons with priority > 0 unless warming is enabled globally.
  private buildDaimons(
    dataset: Dataset,
    existing: ISourceInfo | null,
    defaultTypes: Set<string> | null
  ): IDaimonRequest[] {
    const daimons: IDaimonRequest[] = []
    const catalog = this.trexsqlCatalog(dataset)
    const qualify = (schema: string) => (catalog ? `${catalog}.${schema}` : schema)
    const priorityFor = (daimonType: IDaimonRequest['daimonType']): number => {
      const current = existing?.daimons?.find((d) => d.daimonType === daimonType)
      if (current && current.priority >= 0) {
        return current.priority
      }
      if (daimonType === 'Results') {
        return 1
      }
      return defaultTypes && !defaultTypes.has(daimonType) ? 1 : 0
    }

    if (dataset.schemaName) {
      daimons.push({
        daimonType: 'CDM',
        tableQualifier: qualify(dataset.schemaName),
        priority: priorityFor('CDM'),
      })
    }

    if (dataset.vocabSchemaName) {
      daimons.push({
        daimonType: 'Vocabulary',
        tableQualifier: qualify(dataset.vocabSchemaName),
        priority: priorityFor('Vocabulary'),
      })
    }

    if (dataset.resultsSchemaName) {
      daimons.push({
        daimonType: 'Results',
        tableQualifier: qualify(dataset.resultsSchemaName),
        priority: priorityFor('Results'),
      })
    }

    return daimons
  }
}
