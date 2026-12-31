import { describe, expect, it, vi } from 'vitest'
import PatientAnalytics from '../PatientAnalytics.vue'

type RetakeBaseline = () => Promise<void>

const { retakeEmptyBaseline } = (PatientAnalytics as unknown as { methods: { retakeEmptyBaseline: RetakeBaseline } })
  .methods
const defaults = { filter: { cards: {} }, chartType: 'stacked' }

const run = async (activeBookmarkBaseline: unknown) => {
  const setBaseline = vi.fn()
  await retakeEmptyBaseline.call({
    $store: { state: { bookmark: { activeBookmarkBaseline } }, getters: { getBookmarksData: defaults } },
    $nextTick: () => Promise.resolve(),
    SET_ACTIVE_BOOKMARK_BASELINE: setBaseline,
  } as unknown as void)
  return setBaseline
}

describe('PatientAnalytics: a new exploration opened before the config is ready', () => {
  it('takes the baseline again when the first one was empty', async () => {
    expect(await run({})).toHaveBeenCalledWith(defaults)
  })

  it('keeps a baseline that has content, and does not make one where there is none', async () => {
    expect(await run({ filter: {}, chartType: 'km' })).not.toHaveBeenCalled()
    expect(await run(null)).not.toHaveBeenCalled()
  })
})
