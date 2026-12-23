import { sanitizeIdForCacheId } from '../dataset/entity/dataset.entity.ts'
import type { ISourceInfo, ISourceRequest } from './types.ts'

// A No CDM dataset's cache holds only this schema, with its uploaded Achilles results.
export const NO_CDM_RESULTS_SCHEMA = 'dc_results'

export const noCdmResultsLocation = (datasetId: string) =>
  `${sanitizeIdForCacheId(datasetId)}.${NO_CDM_RESULTS_SCHEMA}`

const qualifier = (source: ISourceInfo, daimonType: string) =>
  source.daimons?.find((d) => d.daimonType === daimonType)?.tableQualifier

export const isNoCdmSource = (source: ISourceInfo) =>
  qualifier(source, 'CDM') === noCdmResultsLocation(source.sourceKey)

/** Where trex reads a source's vocabulary, as `<catalog>.<schema>`. */
export function vocabularyLocation(source: ISourceInfo): string | null {
  const vocabulary = qualifier(source, 'Vocabulary')
  if (!vocabulary) return null
  const [catalog, schema] = vocabulary.includes('.') ? vocabulary.split('.') : [null, vocabulary]
  // trex reads HANA live, so the vocabulary stays in its own schema.
  if (catalog?.endsWith('__srcdb')) return vocabulary
  // A cache build copies the vocabulary tables into the CDM schema.
  const cacheSchema = qualifier(source, 'CDM')?.split('.').pop() ?? schema
  return `${catalog ?? sanitizeIdForCacheId(source.sourceKey)}.${cacheSchema}`
}

/** Atlas's default vocabulary: the highest priority, and the first in the list on a tie. */
export function findSharedVocabulary(sources: ISourceInfo[]): string | null {
  let best: { location: string; priority: number } | null = null
  for (const source of sources) {
    const location = isNoCdmSource(source) ? null : vocabularyLocation(source)
    if (!location) continue
    const priority = source.daimons!.find((d) => d.daimonType === 'Vocabulary')!.priority ?? 0
    if (!best || priority > best.priority) best = { location, priority }
  }
  return best?.location ?? null
}

/** No CDM datasets whose vocabulary no longer belongs to any source. */
export function findOrphanedNoCdmSources(sources: ISourceInfo[]): string[] {
  const available = new Set(sources.filter((s) => !isNoCdmSource(s)).map(vocabularyLocation))
  return sources
    .filter((s) => isNoCdmSource(s) && !available.has(qualifier(s, 'Vocabulary') ?? null))
    .map((s) => s.sourceKey)
}

export function noCdmSourceRequest(
  dataset: { id: string; name: string },
  vocabulary: string,
  connection: Pick<ISourceRequest, 'dialect' | 'connectionString' | 'username' | 'password'>,
): ISourceRequest {
  const results = noCdmResultsLocation(dataset.id)
  return {
    key: dataset.id,
    name: dataset.name,
    ...connection,
    // WebAPI's reports refuse a source without a CDM daimon, though none of them
    // reads it. Priority 0 keeps this source from becoming anyone's default.
    daimons: [
      { daimonType: 'CDM', tableQualifier: results, priority: 0 },
      { daimonType: 'Vocabulary', tableQualifier: vocabulary, priority: 0 },
      { daimonType: 'Results', tableQualifier: results, priority: 0 },
    ],
    krbAuthMethod: 'DEFAULT',
  }
}
