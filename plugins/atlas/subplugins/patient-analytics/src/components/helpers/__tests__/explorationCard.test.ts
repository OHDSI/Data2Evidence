import { describe, expect, it } from 'vitest'
import { D2eExplorationCardStatus } from '@d2e/ui'
import { toExplorationCard } from '../explorationCard'

const label = (key: string) => key

describe('exploration card presentation', () => {
  it('keeps the three metadata rows when a bookmark has never run', () => {
    const record = { displayName: 'Draft', bookmark: { id: 'b1' } } as BookmarkDisplay
    const card = toExplorationCard(record, label)
    expect(card.source).toBe(record)
    expect(card.id).toBe('bookmark:b1')
    expect(card.personCount).toBeUndefined()
    expect(card.cohortDefinitionId).toBeNull()
    expect(card.canBeMaterialised).toBe(true)
    expect(card.metadata.map(row => row.value)).toEqual(['-', '-', '-'])
  })

  it('keeps zero patients distinct from a missing count on a standalone cohort', () => {
    const record = { displayName: 'Empty', cohortDefinition: { id: 9, patientCount: 0 } } as BookmarkDisplay
    const card = toExplorationCard(record, label)
    expect(card.id).toBe('cohort:9')
    expect(card.personCount).toBe('0')
    expect(card.canBeMaterialised).toBe(false)
    expect(card.bmkId).toBeNull()
  })

  it('offers rematerialization and keeps bookmark and cohort IDs separate', () => {
    const record = {
      displayName: 'Updated',
      bookmark: { id: 'b2', materializationStatus: D2eExplorationCardStatus.STALE },
      cohortDefinition: { id: 7, patientCount: 12 },
    } as BookmarkDisplay
    const card = toExplorationCard(record, label)
    expect(card.materializeLabel).toBe('MRI_PA_BUTTON_REMATERIALIZE')
    expect(card.id).toBe('bookmark:b2')
    expect(card.cohortDefinitionId).toBe('7')
    expect(card.metadata[1].value).toBe(7)
  })
})
