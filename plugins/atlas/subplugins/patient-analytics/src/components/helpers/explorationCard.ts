import { D2eExplorationCardStatus } from '@d2e/ui'
import DateUtils from '../../utils/DateUtils'
import { cardStatus } from './explorationCardStatus'
import { dataQualityCohortId } from './explorationDataQuality'
import { toCardId } from './explorationList'

export const EMPTY_VALUE = '-'

export function toExplorationCard(card: BookmarkDisplay, getText: (key: string) => string) {
  const bookmark = card.bookmark
  const cohortDefinition = card.cohortDefinition
  const id = toCardId(card)
  const status = cardStatus(card)
  const isStale = status === D2eExplorationCardStatus.STALE
  const idLabel = getText('MRI_PA_EXPLORATIONS_ID_LABEL')
  const personCount =
    typeof cohortDefinition?.patientCount === 'number' ? cohortDefinition.patientCount.toLocaleString() : undefined
  const lastMaterialized = DateUtils.displayExplorationDate(cohortDefinition?.createdOn) || EMPTY_VALUE
  const cohortId = cohortDefinition?.id ?? EMPTY_VALUE
  const description = cohortDefinition?.description || EMPTY_VALUE
  const createdBy = bookmark?.username || EMPTY_VALUE
  const lastUpdated = DateUtils.displayExplorationDate(bookmark?.dateModified) || EMPTY_VALUE
  const version = bookmark?.version ?? EMPTY_VALUE

  return {
    id,
    source: card,
    name: card.displayName,
    bmkId: bookmark?.id ?? null,
    chartType: bookmark?.chartType ?? null,
    isMaterialised: Boolean(cohortDefinition),
    // DQD reports on a cohort definition, so a never-materialised
    // exploration has nothing to open. The rule lives in the helper, beside
    // the Analyze one, so it is testable without mounting the page.
    cohortDefinitionId: dataQualityCohortId(card),
    // A type 'M' record has no bookmark, so there is nothing to materialise;
    // offering it posts a URL with "null".
    canBeMaterialised: Boolean(bookmark),
    status,
    // A stale card offers Re-materialize in place of Materialize.
    materializeLabel: getText(isStale ? 'MRI_PA_BUTTON_REMATERIALIZE' : 'MRI_PA_BUTTON_ADD_TO_COLLECTION'),
    // The card prop is documented as pre-formatted, so localise here.
    personCount,
    description,
    lastMaterialized,
    cohortId,
    createdBy,
    lastUpdated,
    version,
    // A never-materialised exploration keeps its rows and shows a dash, rather
    // than dropping them and changing the card's height (Figma 1810:241322).
    metadata: [
      { label: getText('MRI_PA_EXPLORATIONS_LAST_MATERIALISED'), value: lastMaterialized },
      // The frame's id row is the materialised cohort's id, so a card that has
      // never been materialised shows a dash (Figma 1798:192928).
      { label: idLabel, value: cohortId },
      { label: getText('MRI_PA_EXPLORATIONS_DESCRIPTION_LABEL'), value: description },
    ],
    bookmarkRows: [
      { label: getText('MRI_PA_EXPLORATIONS_CREATED_BY'), value: createdBy },
      { label: getText('MRI_PA_EXPLORATIONS_LAST_UPDATED'), value: lastUpdated },
      { label: getText('MRI_PA_EXPLORATIONS_VERSION'), value: version },
    ],
  }
}
