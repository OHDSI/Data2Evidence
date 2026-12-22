import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPortalContextStore } from '@/stores/portalContext'
import { SET_DATASET_RELOAD_IN_PROGRESS } from '@/store/mutation-types'
import { installDatasetChangeWatcher } from '../datasetWatcher'

const createDeferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>(res => {
    resolve = res
  })

  return { promise, resolve }
}

describe('bootstrap/datasetWatcher', () => {
  it('triggers dataset reload flow on dataset change in order', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const calls: string[] = []
    const vuexStore = {
      commit: vi.fn((name: string) => calls.push(`commit:${name}`)),
      dispatch: vi.fn(async (name: string) => {
        calls.push(`dispatch:${name}`)
      }),
    } as any

    const stop = installDatasetChangeWatcher(portalContext, vuexStore)

    portalContext.applyProps({ datasetId: 'ds-2' })
    await nextTick()

    await vi.waitFor(() => {
      expect(calls).toEqual([
        `commit:${SET_DATASET_RELOAD_IN_PROGRESS}`,
        'commit:SET_ACTIVE_BOOKMARK',
        'commit:RESET_ALL_BOOKMARKS',
        'dispatch:setDataset',
        'dispatch:setDatasetReleaseId',
        'commit:RESET_DATASET_CACHE',
        'dispatch:requestMriConfig',
        'dispatch:refreshBookmarksForDatasetSwitch',
        `commit:${SET_DATASET_RELOAD_IN_PROGRESS}`,
      ])
    })

    stop()
  })

  it('runs the reload flow at install when the store holds a different dataset', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-2',
      releaseId: 'rel-2',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const calls: string[] = []
    const vuexStore = {
      getters: { getSelectedDataset: { id: 'ds-1' } },
      commit: vi.fn((name: string) => calls.push(`commit:${name}`)),
      dispatch: vi.fn(async (name: string) => {
        calls.push(`dispatch:${name}`)
      }),
    } as any

    const stop = installDatasetChangeWatcher(portalContext, vuexStore)

    await vi.waitFor(() => {
      expect(calls).toEqual([
        `commit:${SET_DATASET_RELOAD_IN_PROGRESS}`,
        'commit:SET_ACTIVE_BOOKMARK',
        'commit:RESET_ALL_BOOKMARKS',
        'dispatch:setDataset',
        'dispatch:setDatasetReleaseId',
        'commit:RESET_DATASET_CACHE',
        'dispatch:requestMriConfig',
        'dispatch:refreshBookmarksForDatasetSwitch',
        `commit:${SET_DATASET_RELOAD_IN_PROGRESS}`,
      ])
    })

    stop()
  })

  it('clears the reload flag when an install-time reload fails', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-2',
      releaseId: 'rel-2',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'requestMriConfig') {
        throw new Error('config failed')
      }
    })

    const stop = installDatasetChangeWatcher(portalContext, {
      getters: { getSelectedDataset: { id: 'ds-1' } },
      commit,
      dispatch,
    } as any)

    await vi.waitFor(() => {
      expect(commit).toHaveBeenCalledWith(SET_DATASET_RELOAD_IN_PROGRESS, { datasetReloadInProgress: false })
    })

    stop()
  })

  it('a subscriber change supersedes an in-flight install-time reload', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-2',
      releaseId: 'rel-2',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const installRequest = createDeferred()
    let requestMriConfigCount = 0
    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'requestMriConfig') {
        requestMriConfigCount += 1
        if (requestMriConfigCount === 1) {
          await installRequest.promise
        }
      }
    })

    const stop = installDatasetChangeWatcher(portalContext, {
      getters: { getSelectedDataset: { id: 'ds-1' } },
      commit,
      dispatch,
    } as any)

    await vi.waitFor(() => {
      expect(requestMriConfigCount).toBe(1)
    })
    portalContext.applyProps({ datasetId: 'ds-3' })
    await nextTick()

    installRequest.resolve()

    await vi.waitFor(() => {
      const finishCalls = commit.mock.calls.filter(
        ([mutation, payload]) =>
          mutation === SET_DATASET_RELOAD_IN_PROGRESS && payload?.datasetReloadInProgress === false
      )
      expect(finishCalls.length).toBe(1)
      // Each reload sends its list request alongside its config request, so the
      // superseded one has sent one too; fireBookmarkQuery drops that response
      // because the selected dataset no longer matches.
      const refreshCalls = dispatch.mock.calls.filter(([action]) => action === 'refreshBookmarksForDatasetSwitch')
      expect(refreshCalls.length).toBe(2)
    })

    stop()
  })

  it('does not run the reload flow at install when the store dataset matches', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const vuexStore = {
      getters: { getSelectedDataset: { id: 'ds-1' } },
      commit: vi.fn(),
      dispatch: vi.fn(async () => {}),
    } as any

    const stop = installDatasetChangeWatcher(portalContext, vuexStore)
    await nextTick()

    expect(vuexStore.commit).not.toHaveBeenCalled()
    expect(vuexStore.dispatch).not.toHaveBeenCalled()

    stop()
  })

  it('does not run the reload flow at install on first mount with no persisted dataset', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const vuexStore = {
      getters: {},
      commit: vi.fn(),
      dispatch: vi.fn(async () => {}),
    } as any

    const stop = installDatasetChangeWatcher(portalContext, vuexStore)
    await nextTick()

    expect(vuexStore.commit).not.toHaveBeenCalled()
    expect(vuexStore.dispatch).not.toHaveBeenCalled()

    stop()
  })

  it('does not trigger reload flow when watched values are unchanged', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const vuexStore = {
      commit: vi.fn(),
      dispatch: vi.fn(async () => {}),
    } as any

    const stop = installDatasetChangeWatcher(portalContext, vuexStore)

    portalContext.applyProps({ debug: true })
    await nextTick()

    expect(vuexStore.commit).not.toHaveBeenCalled()
    expect(vuexStore.dispatch).not.toHaveBeenCalled()

    stop()
  })

  it('clears dataset reload loading flag when requestMriConfig fails', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'requestMriConfig') {
        throw new Error('config failed')
      }
    })

    const stop = installDatasetChangeWatcher(portalContext, { commit, dispatch } as any)

    portalContext.applyProps({ datasetId: 'ds-3' })
    await nextTick()

    await vi.waitFor(() => {
      expect(commit).toHaveBeenCalledWith(SET_DATASET_RELOAD_IN_PROGRESS, { datasetReloadInProgress: false })
    })
    expect(dispatch).toHaveBeenCalledWith('requestMriConfig')

    stop()
  })

  it('keeps only latest dataset reload completion effects when updates overlap', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const setDatasetA = createDeferred()
    const requestLatest = createDeferred()
    let setDatasetCount = 0

    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'setDataset') {
        setDatasetCount += 1
        if (setDatasetCount === 1) {
          await setDatasetA.promise
        }
      }

      if (name === 'requestMriConfig' && setDatasetCount >= 2) {
        await requestLatest.promise
      }
    })

    const stop = installDatasetChangeWatcher(portalContext, { commit, dispatch } as any)

    portalContext.applyProps({ datasetId: 'ds-2' })
    await nextTick()

    portalContext.applyProps({ datasetId: 'ds-3' })
    await nextTick()

    setDatasetA.resolve()

    await vi.waitFor(() => {
      expect(setDatasetCount).toBe(2)
      // Only the latest switch gets as far as loading its cohort list.
      const refreshCalls = dispatch.mock.calls.filter(([action]) => action === 'refreshBookmarksForDatasetSwitch')
      expect(refreshCalls.length).toBe(1)
    })

    requestLatest.resolve()

    await vi.waitFor(() => {
      const refreshCalls = dispatch.mock.calls.filter(([action]) => action === 'refreshBookmarksForDatasetSwitch')
      expect(refreshCalls.length).toBe(1)

      const reloadFinishCalls = commit.mock.calls.filter(
        ([mutation, payload]) =>
          mutation === SET_DATASET_RELOAD_IN_PROGRESS && payload?.datasetReloadInProgress === false
      )
      expect(reloadFinishCalls.length).toBe(1)
    })

    stop()
  })

  it('does not clear dataset reload flag until latest overlapping reload completes', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const setDatasetA = createDeferred()
    const requestLatest = createDeferred()
    let setDatasetCount = 0

    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'setDataset') {
        setDatasetCount += 1
        if (setDatasetCount === 1) {
          await setDatasetA.promise
        }
      }

      if (name === 'requestMriConfig' && setDatasetCount >= 2) {
        await requestLatest.promise
      }
    })

    const stop = installDatasetChangeWatcher(portalContext, { commit, dispatch } as any)

    portalContext.applyProps({ datasetId: 'ds-2' })
    await nextTick()
    portalContext.applyProps({ datasetId: 'ds-3' })
    await nextTick()

    setDatasetA.resolve()

    await vi.waitFor(() => {
      expect(setDatasetCount).toBe(2)
    })

    const reloadFinishCallsBeforeLatestResolves = commit.mock.calls.filter(
      ([mutation, payload]) => mutation === SET_DATASET_RELOAD_IN_PROGRESS && payload?.datasetReloadInProgress === false
    )
    expect(reloadFinishCallsBeforeLatestResolves.length).toBe(0)

    requestLatest.resolve()

    await vi.waitFor(() => {
      const reloadFinishCalls = commit.mock.calls.filter(
        ([mutation, payload]) =>
          mutation === SET_DATASET_RELOAD_IN_PROGRESS && payload?.datasetReloadInProgress === false
      )
      expect(reloadFinishCalls.length).toBe(1)
    })

    stop()
  })

  it('requests the cohort list alongside the config, handing it the pending config load', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const config = createDeferred()
    let configPromise: Promise<void> | undefined
    const commit = vi.fn()
    const dispatch = vi.fn((name: string) => {
      if (name === 'requestMriConfig') {
        configPromise = config.promise
        return configPromise
      }
      return Promise.resolve()
    })

    const stop = installDatasetChangeWatcher(portalContext, { commit, dispatch } as any)

    portalContext.applyProps({ datasetId: 'ds-2' })
    await nextTick()

    // The list goes out while the config is still loading, and gets that load to wait on.
    await vi.waitFor(() => {
      expect(dispatch).toHaveBeenCalledWith('refreshBookmarksForDatasetSwitch', { configReady: configPromise })
    })

    config.resolve()
    stop()
  })

  it('lowers the overlay once the config is in, while the cohort list is still loading', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const config = createDeferred()
    const refreshBookmarks = createDeferred()
    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'requestMriConfig') {
        await config.promise
      }
      if (name === 'refreshBookmarksForDatasetSwitch') {
        await refreshBookmarks.promise
      }
    })
    const finishCalls = () =>
      commit.mock.calls.filter(
        ([mutation, payload]) =>
          mutation === SET_DATASET_RELOAD_IN_PROGRESS && payload?.datasetReloadInProgress === false
      )

    const stop = installDatasetChangeWatcher(portalContext, { commit, dispatch } as any)

    portalContext.applyProps({ datasetId: 'ds-2' })
    await nextTick()

    await vi.waitFor(() => {
      expect(dispatch).toHaveBeenCalledWith('refreshBookmarksForDatasetSwitch', expect.anything())
    })
    expect(finishCalls().length).toBe(0)

    config.resolve()

    await vi.waitFor(() => {
      expect(finishCalls().length).toBe(1)
    })

    refreshBookmarks.resolve()
    stop()
  })

  it('a failed cohort list load neither holds the overlay nor goes unhandled', async () => {
    setActivePinia(createPinia())
    const portalContext = createPortalContextStore({
      getToken: async () => 'token',
      datasetId: 'ds-1',
      releaseId: 'rel-1',
      username: 'user-1',
      locale: 'en',
      features: [],
      featuresLoading: false,
    })

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const commit = vi.fn()
    const dispatch = vi.fn(async (name: string) => {
      if (name === 'refreshBookmarksForDatasetSwitch') {
        throw new Error('list failed')
      }
    })

    const stop = installDatasetChangeWatcher(portalContext, { commit, dispatch } as any)

    portalContext.applyProps({ datasetId: 'ds-2' })
    await nextTick()

    await vi.waitFor(() => {
      expect(commit).toHaveBeenCalledWith(SET_DATASET_RELOAD_IN_PROGRESS, { datasetReloadInProgress: false })
      expect(consoleError).toHaveBeenCalledWith(
        '[datasetWatcher] Cohort list reload on dataset change failed',
        expect.any(Error)
      )
    })

    consoleError.mockRestore()
    stop()
  })
})
