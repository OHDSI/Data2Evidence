import { beforeEach, describe, expect, it, vi } from 'vitest'
import PatientAnalytics from '../PatientAnalytics.vue'
import { BUILDER_ENTRY_KEY, createOwnRouteTracker, isBuilderEntry } from '../helpers/explorationHistory'

type Context = {
  ownRouteTracker: ReturnType<typeof createOwnRouteTracker>
  displayCohorts: boolean
  hasActiveBookmark: boolean
  unsavedChanges: { isDirty: { value: boolean } }
  toggleCohorts: ReturnType<typeof vi.fn>
  showExplorationList: ReturnType<typeof vi.fn>
}

const { onHistoryPop } = (PatientAnalytics as unknown as { methods: { onHistoryPop: (event: unknown) => void } })
  .methods

const context = (overrides: Partial<Context> & { dirty: boolean }): Context => {
  const { dirty, ...rest } = overrides
  return {
    ownRouteTracker: createOwnRouteTracker(() => window.location),
    displayCohorts: false,
    hasActiveBookmark: true,
    unsavedChanges: { isDirty: { value: dirty } },
    toggleCohorts: vi.fn(),
    showExplorationList: vi.fn(),
    ...rest,
  }
}

const pop = (ctx: Context, state: unknown) => onHistoryPop.call(ctx, new PopStateEvent('popstate', { state }))

describe('PatientAnalytics: browser Back from the builder', () => {
  beforeEach(() => window.history.replaceState({ position: 1 }, '', '#/plugins/patient-analytics/'))

  it('goes to the list when nothing is unsaved', () => {
    const ctx = context({ dirty: false })

    pop(ctx, { position: 1 })

    expect(ctx.toggleCohorts).toHaveBeenCalledWith(true, true)
    expect(ctx.showExplorationList).not.toHaveBeenCalled()
  })

  it('stays in the builder and asks first when there are unsaved changes', () => {
    const ctx = context({ dirty: true })

    pop(ctx, { position: 1 })

    expect(ctx.toggleCohorts).not.toHaveBeenCalled()
    expect(ctx.showExplorationList).toHaveBeenCalledTimes(1)
    expect(isBuilderEntry(window.history.state)).toBe(true)
  })

  it('returns to the builder on Forward without asking', () => {
    const ctx = context({ dirty: true, displayCohorts: true })

    pop(ctx, { position: 2, [BUILDER_ENTRY_KEY]: true })

    expect(ctx.toggleCohorts).toHaveBeenCalledWith(false, true)
    expect(ctx.showExplorationList).not.toHaveBeenCalled()
  })

  it('leaves a move to another Atlas page, and the way back from it, to the host', () => {
    const ctx = context({ dirty: true })

    window.history.replaceState(null, '', '#/concepts')
    pop(ctx, null)
    window.history.replaceState({ position: 1 }, '', '#/plugins/patient-analytics/?datasetId=1')
    pop(ctx, { position: 1 })

    expect(ctx.showExplorationList).not.toHaveBeenCalled()
    expect(ctx.toggleCohorts).not.toHaveBeenCalled()

    pop(ctx, { position: 1 })
    expect(ctx.showExplorationList).toHaveBeenCalledTimes(1)
  })
})
