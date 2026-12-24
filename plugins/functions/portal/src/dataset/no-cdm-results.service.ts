import { HttpException, Injectable, SCOPE } from '@danet/core'
import { keepsUploadedResultsInCache } from '../../../_shared/no-cdm.ts'
import { RequestContextService } from '../common/request-context.service.ts'
import { createLogger } from '../logger.ts'
import { UserMgmtService } from '../user-mgmt/user-mgmt.service.ts'
import { JobPluginsApi } from '../webapi/jobplugins.api.ts'
import {
  findOrphanedNoCdmSources,
  findSharedVocabularies,
  NO_CDM_RESULTS_SCHEMA,
  noCdmSourceRequest,
} from '../webapi/no-cdm-source.ts'
import { WebApiSourceApi } from '../webapi/webapi-source.api.ts'
import { WebApiSourceService } from '../webapi/webapi-source.service.ts'
import { sanitizeIdForCacheId } from './entity/dataset.entity.ts'
import { DatasetDetailRepository, DatasetRepository } from './repository/index.ts'
import { TrexApiService } from './trex-api.service.ts'

// Uploaded Achilles results of a dataset without an OMOP CDM: its own cache holds them
// and a WebAPI source makes Atlas show them. The dataset itself does not change.
@Injectable({ scope: SCOPE.REQUEST })
export class NoCdmResultsService {
  private readonly logger = createLogger(this.constructor.name)
  // Read once: removals finish after the response, when the context may hold another request's token.
  private readonly originalToken: string | undefined

  constructor(
    private readonly datasetRepo: DatasetRepository,
    private readonly detailRepo: DatasetDetailRepository,
    requestContextService: RequestContextService,
    private readonly webApiSourceApi: WebApiSourceApi,
    private readonly webApiSourceService: WebApiSourceService,
    private readonly jobPluginsApi: JobPluginsApi,
    private readonly trexApiService: TrexApiService,
    private readonly userMgmtService: UserMgmtService,
  ) {
    this.originalToken = requestContextService.getOriginalToken()
  }

  /** Creates the cache if needed and says where the results and the vocabulary are. */
  async prepare(datasetId: string) {
    await this.getNoCdmDataset(datasetId)
    const [vocabSchemaName, ...fallbackVocabSchemas] = findSharedVocabularies(
      await this.webApiSourceApi.getSources(this.token()),
    )
    if (!vocabSchemaName) throw new HttpException(409, 'No shared vocabulary is available')
    const cacheId = sanitizeIdForCacheId(datasetId)
    await this.trexApiService.createCache(cacheId)
    return { cacheId, resultsSchema: NO_CDM_RESULTS_SCHEMA, vocabSchemaName, fallbackVocabSchemas }
  }

  /** Called once the results are loaded, so Atlas never lists a dataset with empty reports. */
  async register(datasetId: string, vocabSchemaName: string) {
    if (!/^\w+\.\w+$/.test(vocabSchemaName ?? '')) {
      throw new HttpException(400, 'vocabSchemaName must be <catalog>.<schema>')
    }
    const dataset = await this.getNoCdmDataset(datasetId)
    const detail = await this.detailRepo.getDetail(datasetId)
    const request = noCdmSourceRequest(
      { id: datasetId, name: detail?.name ?? datasetId },
      vocabSchemaName,
      this.webApiSourceService.trexsqlConnection(),
    )
    const sources = await this.webApiSourceApi.getSources(this.token())
    const existing = sources.find((s) => s.sourceKey === datasetId)
    if (existing) {
      await this.webApiSourceApi.updateSource(existing.sourceId, request, this.token())
    } else {
      await this.webApiSourceApi.createSource(request, this.token())
    }
    // Researchers need the source's role, which older No CDM datasets were created without.
    if (dataset.tokenDatasetCode) {
      await this.userMgmtService
        .ensureDatasetRole(datasetId, dataset.tokenDatasetCode)
        .catch((err) => this.logger.error(`Dataset role sync failed for ${datasetId}: ${err}`))
    }
    // The vocabulary's dataset may have been deleted during the load.
    await this.replaceMissingVocabulary(datasetId)
      .catch((err) => this.logger.error(`Vocabulary check failed for ${datasetId}: ${err}`))
    return { sourceKey: datasetId }
  }

  async remove(datasetId: string) {
    await this.webApiSourceService.deleteSourceForDataset(datasetId, this.token())
    await this.webApiSourceApi.deleteCacheFile(sanitizeIdForCacheId(datasetId), this.token())
  }

  /** After a dataset is deleted: move the No CDM datasets that used its vocabulary to the next one. */
  async replaceMissingVocabulary(onlyDatasetId?: string) {
    const sources = await this.webApiSourceApi.getSources(this.token())
    const orphaned = findOrphanedNoCdmSources(sources)
      .filter((id) => !onlyDatasetId || id === onlyDatasetId)
    if (orphaned.length === 0) return
    if (findSharedVocabularies(sources).length === 0) {
      this.logger.warn(`No shared vocabulary left for No CDM datasets ${orphaned.join(', ')}`)
      return
    }
    for (const datasetId of orphaned) {
      try {
        // The run rebuilds concept_hierarchy, then registers the source with the new vocabulary.
        await this.jobPluginsApi.rebuildDcVocabulary(datasetId, this.token())
      } catch (error) {
        this.logger.error(`Could not move ${datasetId} to another vocabulary: ${error}`)
      }
    }
  }

  private token(): string {
    if (!this.originalToken) throw new HttpException(401, 'No auth token available')
    return this.originalToken
  }

  private async getNoCdmDataset(datasetId: string) {
    const dataset = datasetId ? await this.datasetRepo.getDataset(datasetId) : null
    if (!dataset) throw new HttpException(404, `Dataset ${datasetId} not found`)
    if (!keepsUploadedResultsInCache(dataset)) {
      throw new HttpException(400, `Dataset ${datasetId} has a CDM`)
    }
    return dataset
  }
}
