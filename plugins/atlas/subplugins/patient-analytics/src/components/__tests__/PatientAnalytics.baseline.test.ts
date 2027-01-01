import { describe, expect, it, vi } from 'vitest'
import PatientAnalytics from '../PatientAnalytics.vue'

type FinishEarlyOpen = () => Promise<void>

const { finishEarlyOpen } = (PatientAnalytics as unknown as { methods: { finishEarlyOpen: FinishEarlyOpen } }).methods

const run = async (getActiveBookmarkBaseline: unknown, getActiveBookmark: unknown) => {
  const captureBaseline = vi.fn()
  const loadSavedExploration = vi.fn()
  await finishEarlyOpen.call({
    $store: { getters: { getActiveBookmarkBaseline, getBookmarkById: () => ({ chartType: 'km' }) } },
    getActiveBookmark,
    captureBaseline,
    loadSavedExploration,
  } as unknown as void)
  return { captureBaseline, loadSavedExploration }
}

describe('PatientAnalytics: an exploration opened before the config is ready', () => {
  it('takes the baseline of a new exploration again', async () => {
    const { captureBaseline, loadSavedExploration } = await run({}, { isNew: true })
    expect(captureBaseline).toHaveBeenCalledTimes(1)
    expect(loadSavedExploration).not.toHaveBeenCalled()
  })

  it('loads a saved exploration again, because the default filters replaced its own', async () => {
    const { captureBaseline, loadSavedExploration } = await run({}, { isNew: false, bmkId: 'bmk-1' })
    expect(loadSavedExploration).toHaveBeenCalledWith('bmk-1', 'km')
    expect(captureBaseline).not.toHaveBeenCalled()
  })

  it.each([
    ['has a complete baseline', { filter: {} }, { isNew: true }],
    ['has no baseline', null, { isNew: true }],
    ['is not open', {}, null],
  ])('does nothing when the exploration %s', async (_state, baseline, active) => {
    const { captureBaseline, loadSavedExploration } = await run(baseline, active)
    expect(captureBaseline).not.toHaveBeenCalled()
    expect(loadSavedExploration).not.toHaveBeenCalled()
  })
})
