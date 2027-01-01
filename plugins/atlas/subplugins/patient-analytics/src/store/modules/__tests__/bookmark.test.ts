import { vi, describe, expect, it, afterEach } from 'vitest'

vi.mock('axios')
vi.mock('@/stores/notifications', () => ({
  useNotificationStore: () => ({
    setToastMessage: vi.fn(),
    setAlertMessage: vi.fn(),
  }),
}))
vi.mock('@/store', () => ({
  default: {
    getters: {},
    dispatch: vi.fn(),
    commit: vi.fn(),
  },
}))
vi.mock('@/utils/BookmarkUtils', () => ({
  formatBookmark: vi.fn(bookmark => bookmark),
  formatCohortDefinition: vi.fn(cohortDefinition => cohortDefinition),
  processExplorationList: vi.fn(() => ({ bookmarks: [], materializedCohorts: [], canMaterialize: false })),
}))

import bookmarkModule from '../bookmark'
import * as types from '../../mutation-types'
import { processExplorationList } from '@/utils/BookmarkUtils'

describe('store - bookmark', () => {
  describe('mutations', () => {
    let state: {
      bookmarks: any[]
      materializedCohorts: any[]
      filterSummaryVisible: boolean
      schemaName: string
      activeBookmark: any
      addNewCohort: boolean
      loading: boolean
      loadError: boolean
      canDatasetMaterializeCohorts: boolean
      canMaterializeCohortDatasetId: string
      bookmarksDatasetId: string
      isRestoringBookmark: boolean
      activeBookmarkBaseline: any
    }

    beforeEach(() => {
      state = {
        bookmarks: [],
        materializedCohorts: [],
        filterSummaryVisible: false,
        schemaName: '',
        activeBookmark: null,
        addNewCohort: false,
        loading: false,
        loadError: false,
        canDatasetMaterializeCohorts: false,
        canMaterializeCohortDatasetId: '',
        bookmarksDatasetId: '',
        isRestoringBookmark: false,
        activeBookmarkBaseline: null,
      }
    })

    it('SET_ACTIVE_BOOKMARK sets new bookmark and resets baseline', () => {
      const bookmark = { bmkId: '123', bookmarkname: 'Test' }
      state.activeBookmarkBaseline = { filter: {} }
      bookmarkModule.mutations[types.SET_ACTIVE_BOOKMARK](state, bookmark)
      expect(state.activeBookmark).toEqual({ ...bookmark, isNew: false })
      expect(state.activeBookmarkBaseline).toBeNull()
    })

    it('SET_ACTIVE_BOOKMARK preserves properties when updating bookmarkname', () => {
      state.activeBookmark = {
        bmkId: '123',
        bookmarkname: 'Old Name',
        cohortDefinitionId: '456',
        bookmark: '{"filter":{}}',
      }

      bookmarkModule.mutations[types.SET_ACTIVE_BOOKMARK](state, {
        ...state.activeBookmark,
        bookmarkname: 'New Name',
      })

      expect(state.activeBookmark.bmkId).toBe('123')
      expect(state.activeBookmark.bookmarkname).toBe('New Name')
      expect(state.activeBookmark.cohortDefinitionId).toBe('456')
      expect(state.activeBookmark.bookmark).toBe('{"filter":{}}')
    })

    it('SET_ACTIVE_BOOKMARK clears baseline when null', () => {
      state.activeBookmarkBaseline = { filter: {} }
      state.activeBookmark = { bmkId: '123', bookmarkname: 'Test' }
      bookmarkModule.mutations[types.SET_ACTIVE_BOOKMARK](state, null)
      expect(state.activeBookmark).toBeNull()
      expect(state.activeBookmarkBaseline).toBeNull()
    })

    it('SET_ACTIVE_BOOKMARK_BASELINE stores the baseline data', () => {
      const baseline = { filter: { foo: 'bar' }, chartType: 'stacked' }
      bookmarkModule.mutations[types.SET_ACTIVE_BOOKMARK_BASELINE](state, baseline)
      expect(state.activeBookmarkBaseline).toEqual(baseline)
    })

    it('SET_BOOKMARKS_DATASET_ID records the dataset the cached list belongs to', () => {
      bookmarkModule.mutations[types.SET_BOOKMARKS_DATASET_ID](state, { datasetId: 'dataset-2' })
      expect(state.bookmarksDatasetId).toBe('dataset-2')
    })

    it('RESET_ALL_BOOKMARKS forgets which dataset the cached list belonged to', () => {
      state.bookmarks = [{ bmkId: '1' }]
      state.bookmarksDatasetId = 'dataset-1'
      bookmarkModule.mutations[types.RESET_ALL_BOOKMARKS](state)
      expect(state.bookmarks).toEqual([])
      expect(state.bookmarksDatasetId).toBe('')
    })

    it('SET_BOOKMARKS_LOAD_ERROR toggles the load error flag', () => {
      bookmarkModule.mutations[types.SET_BOOKMARKS_LOAD_ERROR](state, { loadError: true })
      expect(state.loadError).toBe(true)
      bookmarkModule.mutations[types.SET_BOOKMARKS_LOAD_ERROR](state, { loadError: false })
      expect(state.loadError).toBe(false)
    })
  })

  describe('getters', () => {
    describe('getDisplayBookmarks', () => {
      it('builds D, D+M and M cards from a state with no Atlas list', () => {
        const state = {
          bookmarks: [
            {
              bmkId: 'b1',
              bookmarkname: 'with cohort',
              user_id: 'alice',
              shared: false,
              cohortDefinitionId: 5,
              bookmark: '{"filter":{"cards":{"content":[]}}}',
            },
            {
              bmkId: 'b2',
              bookmarkname: 'no cohort',
              user_id: 'alice',
              shared: false,
              bookmark: '{"filter":{"cards":{"content":[]}}}',
            },
          ],
          materializedCohorts: [
            { id: 5, cohortDefinitionName: 'with cohort', createdOn: '2026-01-01', patientCount: 1, description: '' },
            { id: 9, cohortDefinitionName: 'orphan', createdOn: '2026-01-01', patientCount: 1, description: '' },
          ],
        }
        const cards = bookmarkModule.getters.getDisplayBookmarks(state)(false, 'alice')
        expect(cards.map(c => c.displayName).sort()).toEqual(['no cohort', 'orphan', 'with cohort'])
      })
    })

    describe('getCurrentBookmarkHasChanges', () => {
      const createConfig = (overrides = {}) => ({
        _internalConfig: {
          chartOptions: {
            stacked: {
              overlappingHistogramEnabled: true,
              kernelDensityPlotEnabled: true,
              partialOverlaySolidEnabled: true,
              ...overrides,
            },
          },
        },
      })

      const createState = () => ({
        bookmarks: [],
        materializedCohorts: [],
        filterSummaryVisible: false,
        schemaName: '',
        activeBookmark: null,
        addNewCohort: false,
        loading: false,
        canDatasetMaterializeCohorts: false,
        canMaterializeCohortDatasetId: '',
        isRestoringBookmark: false,
        activeBookmarkBaseline: null,
      })

      const callGetter = (state, moduleGetters, rootGetters) =>
        bookmarkModule.getters.getCurrentBookmarkHasChanges(state, moduleGetters, {}, rootGetters)

      it('returns false when baseline matches even if raw saved JSON differs (auto-defaulted colorAxis)', () => {
        const savedBookmark = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: null,
        }
        const liveData = {
          ...savedBookmark,
          colorAxis: 'some.auto.defaulted.axis',
        }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(savedBookmark) }
        state.activeBookmarkBaseline = liveData
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig() }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(false)
      })

      it('returns true when baseline differs from live state for a saved bookmark', () => {
        const savedBookmark = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: null,
        }
        const liveData = {
          ...savedBookmark,
          filter: { changed: true },
        }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(savedBookmark) }
        state.activeBookmarkBaseline = savedBookmark
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig() }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(true)
      })

      it('falls back to saved JSON comparison when no baseline exists', () => {
        const bookmarkData = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: null,
        }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(bookmarkData) }
        const moduleGetters = { getBookmarksData: bookmarkData }
        const rootGetters = { getMriFrontendConfig: createConfig() }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(false)
      })

      it('returns false when a saved overlay mode is disabled by the current config', () => {
        const savedBookmark = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'overlay', showDistributionOverlay: true },
          colorAxis: null,
        }
        const liveData = {
          ...savedBookmark,
          barChartType: { mode: 'stack', showDistributionOverlay: false },
        }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(savedBookmark) }
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig({ overlappingHistogramEnabled: false }) }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(false)
      })

      it('returns true when overlay flag differs and the mode is enabled', () => {
        const savedBookmark = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'overlay', showDistributionOverlay: true },
          colorAxis: null,
        }
        const liveData = {
          ...savedBookmark,
          barChartType: { mode: 'overlay', showDistributionOverlay: false },
        }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(savedBookmark) }
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig() }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(true)
      })

      it('returns false when colorAxis was auto-defaulted over a null baseline', () => {
        const baseline = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: null,
        }
        // The chart auto-picked a color axis after the baseline was captured.
        const liveData = { ...baseline, colorAxis: 'some.auto.defaulted.axis' }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(baseline) }
        state.activeBookmarkBaseline = baseline
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig(), getIsColorAxisAutoDefaulted: true }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(false)
      })

      it('returns true when colorAxis was chosen by the user over a null baseline', () => {
        const baseline = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: null,
        }
        const liveData = { ...baseline, colorAxis: 'user.chosen.axis' }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(baseline) }
        state.activeBookmarkBaseline = baseline
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig(), getIsColorAxisAutoDefaulted: false }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(true)
      })

      it('returns false when the auto-defaulted colorAxis leaked into the baseline (re-open/cached race)', () => {
        // Re-open / navigate-back: onChartDataReady fired BEFORE the baseline was
        // captured, so the baseline holds the auto-selected colorAxis, not null.
        const baseline = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: 'some.auto.defaulted.axis',
        }
        const liveData = { ...baseline }
        const state = createState()
        state.activeBookmark = {
          bmkId: '1',
          bookmarkname: 'Test',
          bookmark: JSON.stringify({ ...baseline, colorAxis: null }),
        }
        state.activeBookmarkBaseline = baseline
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig(), getIsColorAxisAutoDefaulted: true }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(false)
      })

      it('ignores auto-defaulted colorAxis in the saved-JSON fallback comparison', () => {
        const savedBookmark = {
          filter: {},
          chartType: 'stacked',
          axisSelection: [],
          datasetId: 'ds1',
          barChartType: { mode: 'stack', showDistributionOverlay: false },
          colorAxis: null,
        }
        const liveData = { ...savedBookmark, colorAxis: 'some.auto.defaulted.axis' }
        const state = createState()
        state.activeBookmark = { bmkId: '1', bookmarkname: 'Test', bookmark: JSON.stringify(savedBookmark) }
        // No baseline -> exercises the raw-JSON branch.
        const moduleGetters = { getBookmarksData: liveData }
        const rootGetters = { getMriFrontendConfig: createConfig(), getIsColorAxisAutoDefaulted: true }
        expect(callGetter(state, moduleGetters, rootGetters)).toBe(false)
      })
    })
  })

  describe('actions', () => {
    it('loadbookmarkToState does not stay in the restoring state when the exploration is not in the list', async () => {
      const commit = vi.fn()
      const getters = {
        getBookmarkById: () => {
          throw new Error('no such exploration')
        },
      }

      expect(() =>
        (bookmarkModule.actions as any).loadbookmarkToState(
          { commit, dispatch: vi.fn(), getters, rootGetters: {} },
          { bmkId: 'not-there', chartType: null }
        )
      ).toThrow('no such exploration')

      expect(commit).not.toHaveBeenCalledWith(types.SET_IS_RESTORING_BOOKMARK, true)
    })

    describe('fireBookmarkQuery', () => {
      const rootGetters = {
        getMriFrontendConfig: {
          getPaConfigId: () => 'pa-config-id',
        },
        getSelectedDataset: { id: 'dataset-1' },
      }

      it("clears the load error when 'loadAll' succeeds", async () => {
        const commit = vi.fn()
        const dispatch = vi.fn().mockResolvedValue({ data: {} })
        await bookmarkModule.actions.fireBookmarkQuery(
          { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters },
          { method: 'get', params: { cmd: 'loadAll' } }
        )
        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_LOAD_ERROR, { loadError: false })
        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_LOADING, { loading: true })
        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })
      })

      it("sets the load error and rethrows when 'loadAll' fails", async () => {
        const commit = vi.fn()
        const dispatch = vi.fn().mockRejectedValue(new Error('Network Error'))
        await expect(
          bookmarkModule.actions.fireBookmarkQuery(
            { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters },
            { method: 'get', params: { cmd: 'loadAll' } }
          )
        ).rejects.toThrow('Network Error')
        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_LOAD_ERROR, { loadError: true })
        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })
      })

      it('does not commit Atlas cohort definitions, even when the old setting is on', async () => {
        vi.mocked(processExplorationList).mockReturnValueOnce({
          bookmarks: [],
          materializedCohorts: [],
          canMaterialize: false,
          atlasCohortDefinitions: [{ id: 1 }],
        } as any)
        const commit = vi.fn()
        const dispatch = vi.fn().mockResolvedValue({ data: [] })
        const getters = {
          ...rootGetters,
          getMriFrontendConfig: {
            ...rootGetters.getMriFrontendConfig,
            _internalConfig: { panelOptions: { atlasCohortDefinition: true } },
          },
        }
        await bookmarkModule.actions.fireBookmarkQuery(
          { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters: getters },
          { method: 'get', params: { cmd: 'loadAll' } }
        )
        expect(commit.mock.calls.map(([type]) => type)).not.toContain('SET_ATLAS_COHORT_DEFINITIONS')
      })

      it("'loadAll' requests /d2e-webapi/explorations with the dataset id", async () => {
        const dispatch = vi.fn().mockResolvedValue({ data: {} })
        await bookmarkModule.actions.fireBookmarkQuery(
          { state: { bookmarksDatasetId: 'dataset-1' }, commit: vi.fn(), dispatch, rootGetters },
          { method: 'get', params: { cmd: 'loadAll' } }
        )
        expect(dispatch).toHaveBeenCalledWith(
          'ajaxAuth',
          expect.objectContaining({ url: '/d2e-webapi/explorations', datasetId: 'dataset-1' })
        )
      })

      it("'loadAll' commits canMaterialize from the list", async () => {
        vi.mocked(processExplorationList).mockReturnValueOnce({
          bookmarks: [],
          materializedCohorts: [],
          canMaterialize: true,
        })
        const commit = vi.fn()
        const dispatch = vi.fn().mockResolvedValue({ data: {} })
        await bookmarkModule.actions.fireBookmarkQuery(
          { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters },
          { method: 'get', params: { cmd: 'loadAll' } }
        )
        expect(commit).toHaveBeenCalledWith(types.SET_CAN_DATASET_MATERIALIZE_COHORTS, {
          canDatasetMaterializeCohorts: true,
          datasetId: 'dataset-1',
        })
      })

      it("a failed 'loadAll' turns materialize off", async () => {
        const commit = vi.fn()
        const dispatch = vi.fn().mockRejectedValue(new Error('Network Error'))
        await expect(
          bookmarkModule.actions.fireBookmarkQuery(
            { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters },
            { method: 'get', params: { cmd: 'loadAll' } }
          )
        ).rejects.toThrow('Network Error')
        expect(commit).toHaveBeenCalledWith(types.SET_CAN_DATASET_MATERIALIZE_COHORTS, {
          canDatasetMaterializeCohorts: false,
          datasetId: '',
        })
      })
    })

    describe('fireDuplicateBookmarkQuery', () => {
      const rootGetters = {
        getMriFrontendConfig: {
          getPaConfigId: () => 'pa-config-id',
          getDatamodelConfigId: () => 'cdm-config-id',
          getVersion: () => 'cdm-version',
        },
        getSelectedDataset: { id: 'dataset-1' },
      }

      it('posts to the duplicate sub-path with the new name and the config fields', async () => {
        const dispatch = vi.fn().mockResolvedValue({ data: {} })

        await bookmarkModule.actions.fireDuplicateBookmarkQuery(
          { dispatch, rootGetters },
          { bookmarkId: 'bmk-1', newName: 'SNRI Users (Copy)' }
        )

        expect(dispatch).toHaveBeenCalledWith('ajaxAuth', {
          url: '/analytics-svc/api/services/bookmark/bmk-1/duplicate',
          method: 'POST',
          params: {
            newName: 'SNRI Users (Copy)',
            paConfigId: 'pa-config-id',
            cdmConfigId: 'cdm-config-id',
            cdmConfigVersion: 'cdm-version',
            datasetId: 'dataset-1',
          },
        })
      })

      it('reloads the list after the copy is created', async () => {
        const dispatch = vi.fn().mockResolvedValue({ data: {} })

        await bookmarkModule.actions.fireDuplicateBookmarkQuery(
          { dispatch, rootGetters },
          { bookmarkId: 'bmk-1', newName: 'a copy' }
        )

        expect(dispatch).toHaveBeenNthCalledWith(2, 'fireBookmarkQuery', {
          method: 'get',
          params: { cmd: 'loadAll' },
        })
      })

      it('does not reload when the copy fails, and rethrows', async () => {
        // A reload after a failed duplicate would tell the user nothing changed
        // while hiding the reason, and the page's own error path never fires.
        const dispatch = vi.fn().mockRejectedValueOnce(new Error('Bookmark name cannot be empty'))

        await expect(
          bookmarkModule.actions.fireDuplicateBookmarkQuery(
            { dispatch, rootGetters },
            { bookmarkId: 'bmk-1', newName: '' }
          )
        ).rejects.toThrow('Bookmark name cannot be empty')

        expect(dispatch).toHaveBeenCalledTimes(1)
        expect(dispatch).not.toHaveBeenCalledWith('fireBookmarkQuery', expect.anything())
      })
    })

    const createDeferred = () => {
      let resolve!: (value?: any) => void
      let reject!: (reason?: any) => void
      const promise = new Promise((res, rej) => {
        resolve = res
        reject = rej
      })
      return { promise, resolve, reject }
    }

    const flushMicrotasks = () => new Promise(resolve => setTimeout(resolve, 0))

    describe('fireBookmarkQuery - dataset switch', () => {
      const buildRootGetters = (datasetId: string) => ({
        getMriFrontendConfig: {
          getPaConfigId: () => 'pa-config-id',
          getDatamodelConfigId: () => 'cdm-config-id',
          getVersion: () => 'v1',
        },
        getSelectedDataset: { id: datasetId },
        getText: (key: string) => key,
      })

      it("drops the cached list before the request when 'loadAll' targets a different dataset", async () => {
        const commit = vi.fn()
        const request = createDeferred()
        const dispatch = vi.fn(() => request.promise)

        const run = bookmarkModule.actions.fireBookmarkQuery(
          {
            state: { bookmarksDatasetId: 'dataset-1' },
            commit,
            dispatch,
            rootGetters: buildRootGetters('dataset-2'),
          },
          { method: 'get', params: { cmd: 'loadAll' } }
        )

        expect(commit).toHaveBeenCalledWith(types.RESET_ALL_BOOKMARKS)

        request.resolve({ data: {} })
        await run
      })

      it("keeps the cached list in place while 'loadAll' refreshes the same dataset", async () => {
        const commit = vi.fn()
        const request = createDeferred()
        const dispatch = vi.fn(() => request.promise)

        const run = bookmarkModule.actions.fireBookmarkQuery(
          {
            state: { bookmarksDatasetId: 'dataset-1' },
            commit,
            dispatch,
            rootGetters: buildRootGetters('dataset-1'),
          },
          { method: 'get', params: { cmd: 'loadAll' } }
        )

        expect(commit).not.toHaveBeenCalledWith(types.RESET_ALL_BOOKMARKS)

        request.resolve({ data: {} })
        await run
      })

      it('does not drop the cached list for non-loadAll commands', async () => {
        const commit = vi.fn()
        const dispatch = vi.fn().mockResolvedValue({ data: {} })

        await bookmarkModule.actions.fireBookmarkQuery(
          {
            state: { bookmarksDatasetId: 'dataset-1' },
            commit,
            dispatch,
            rootGetters: buildRootGetters('dataset-2'),
          },
          { method: 'post', params: { cmd: 'delete' }, bookmarkId: 'bmk-1' }
        )

        expect(commit).not.toHaveBeenCalledWith(types.RESET_ALL_BOOKMARKS)
      })

      it("stamps the dataset id when 'loadAll' succeeds", async () => {
        const commit = vi.fn()
        const dispatch = vi.fn().mockResolvedValue({ data: {} })

        await bookmarkModule.actions.fireBookmarkQuery(
          {
            state: { bookmarksDatasetId: '' },
            commit,
            dispatch,
            rootGetters: buildRootGetters('dataset-2'),
          },
          { method: 'get', params: { cmd: 'loadAll' } }
        )

        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_DATASET_ID, { datasetId: 'dataset-2' })
      })

      it("ignores a 'loadAll' response when the dataset changed while it was in flight", async () => {
        const commit = vi.fn()
        const request = createDeferred()
        const dispatch = vi.fn(() => request.promise)
        const rootGetters = buildRootGetters('dataset-2')

        const run = bookmarkModule.actions.fireBookmarkQuery(
          { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters },
          { method: 'get', params: { cmd: 'loadAll' } }
        )

        rootGetters.getSelectedDataset = { id: 'dataset-3' }
        request.resolve({ data: {} })
        await run

        expect(commit).not.toHaveBeenCalledWith(types.SET_BOOKMARKS, expect.anything())
        expect(commit).not.toHaveBeenCalledWith(types.SET_BOOKMARKS_DATASET_ID, { datasetId: 'dataset-2' })
      })

      it("still clears the loading flag when a 'loadAll' response is discarded as stale", async () => {
        const commit = vi.fn()
        const request = createDeferred()
        const dispatch = vi.fn(() => request.promise)
        const rootGetters = buildRootGetters('dataset-2')

        const run = bookmarkModule.actions.fireBookmarkQuery(
          { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters },
          { method: 'get', params: { cmd: 'loadAll' } }
        )

        rootGetters.getSelectedDataset = { id: 'dataset-3' }
        request.resolve({ data: {} })
        await run

        expect(commit).toHaveBeenCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })
      })
    })

    describe('fireBookmarkQuery - overlapping loadAll requests', () => {
      const rootGetters = {
        getMriFrontendConfig: {
          getPaConfigId: () => 'pa-config-id',
        },
        getSelectedDataset: { id: 'dataset-1' },
        getText: (key: string) => key,
      }
      const loadAll = () => ({ method: 'get', params: { cmd: 'loadAll' } })

      afterEach(() => {
        vi.mocked(processExplorationList).mockImplementation(() => ({
          bookmarks: [],
          materializedCohorts: [],
          canMaterialize: false,
        }))
      })

      const startTwoLoads = (commit: ReturnType<typeof vi.fn>) => {
        const older = createDeferred()
        const newer = createDeferred()
        const dispatch = vi.fn().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
        const context = { state: { bookmarksDatasetId: 'dataset-1' }, commit, dispatch, rootGetters }
        const olderRun = bookmarkModule.actions.fireBookmarkQuery(context, loadAll())
        const newerRun = bookmarkModule.actions.fireBookmarkQuery(context, loadAll())
        return { older, newer, olderRun, newerRun }
      }

      it('keeps the newer list when an older loadAll response arrives last', async () => {
        vi.mocked(processExplorationList).mockImplementation((data: any) => ({
          bookmarks: data.bookmarks,
          materializedCohorts: [],
          canMaterialize: false,
        }))
        const commit = vi.fn()
        const { older, newer, olderRun, newerRun } = startTwoLoads(commit)

        newer.resolve({ data: { bookmarks: ['newer'] } })
        await newerRun
        older.resolve({ data: { bookmarks: ['older'] } })
        await olderRun

        const listCommits = commit.mock.calls.filter(([type]) => type === types.SET_BOOKMARKS)
        expect(listCommits).toEqual([[types.SET_BOOKMARKS, ['newer']]])
      })

      it('does not show a load error when an older loadAll fails after a newer one succeeded', async () => {
        const commit = vi.fn()
        const { older, newer, olderRun, newerRun } = startTwoLoads(commit)

        newer.resolve({ data: {} })
        await newerRun
        older.reject(new Error('Network Error'))
        await expect(olderRun).rejects.toThrow('Network Error')

        expect(commit).not.toHaveBeenCalledWith(types.SET_BOOKMARKS_LOAD_ERROR, { loadError: true })
      })

      it('applies both lists in order when the older loadAll response arrives first', async () => {
        vi.mocked(processExplorationList).mockImplementation((data: any) => ({
          bookmarks: data.bookmarks,
          materializedCohorts: [],
          canMaterialize: false,
        }))
        const commit = vi.fn()
        const { older, newer, olderRun, newerRun } = startTwoLoads(commit)

        older.resolve({ data: { bookmarks: ['older'] } })
        await olderRun
        newer.resolve({ data: { bookmarks: ['newer'] } })
        await newerRun

        const listCommits = commit.mock.calls.filter(([type]) => type === types.SET_BOOKMARKS)
        expect(listCommits).toEqual([
          [types.SET_BOOKMARKS, ['older']],
          [types.SET_BOOKMARKS, ['newer']],
        ])
      })

      it('keeps the list loading until the newer loadAll settles when the older one arrives first', async () => {
        const commit = vi.fn()
        const { older, newer, olderRun, newerRun } = startTwoLoads(commit)

        older.resolve({ data: {} })
        await olderRun
        expect(commit).not.toHaveBeenCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })

        newer.resolve({ data: {} })
        await newerRun
        expect(commit).toHaveBeenLastCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })
      })

      it('keeps the list loading when a write fails while a loadAll is pending', async () => {
        const commit = vi.fn()
        const pendingLoad = createDeferred()
        const dispatch = vi
          .fn()
          .mockReturnValueOnce(pendingLoad.promise)
          .mockRejectedValueOnce(new Error('Network Error'))
        const context = {
          state: { bookmarksDatasetId: 'dataset-1' },
          commit,
          dispatch,
          rootGetters: {
            ...rootGetters,
            getMriFrontendConfig: {
              ...rootGetters.getMriFrontendConfig,
              getDatamodelConfigId: () => 'cdm-config-id',
              getVersion: () => 'v1',
            },
          },
        }
        const loadRun = bookmarkModule.actions.fireBookmarkQuery(context, loadAll())

        await bookmarkModule.actions.fireBookmarkQuery(context, { params: { cmd: 'insert' } })
        expect(commit).not.toHaveBeenCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })

        pendingLoad.resolve({ data: {} })
        await loadRun
        expect(commit).toHaveBeenLastCalledWith(types.SET_BOOKMARKS_LOADING, { loading: false })
      })
    })

    describe('refreshBookmarksForDatasetSwitch', () => {
      it('loads the list and sends no separate can-materialize check', async () => {
        const dispatched: string[] = []
        const dispatch = vi.fn((name: string) => {
          dispatched.push(name)
          return Promise.resolve()
        })
        const rootGetters = { getAllChartConfigs: { shared: { enabled: false } } }
        await bookmarkModule.actions.refreshBookmarksForDatasetSwitch({ dispatch, rootGetters })
        expect(dispatched).toEqual(['fireBookmarkQuery'])
      })
    })
  })
})
