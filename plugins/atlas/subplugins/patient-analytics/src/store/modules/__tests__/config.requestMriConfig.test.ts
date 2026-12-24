import { vi, describe, expect, it, beforeEach } from 'vitest'

const setFatalMessage = vi.fn()

vi.mock('axios')
vi.mock('@/stores/notifications', () => ({
  useNotificationStore: () => ({ setFatalMessage }),
}))
vi.mock('../../../stores/notifications', () => ({
  useNotificationStore: () => ({ setFatalMessage }),
}))
vi.mock('@/composables/usePortalContext', () => ({
  usePortalContext: () => ({ datasetId: '', releaseId: '' }),
}))

import configModule from '../config'
import * as types from '../../mutation-types'

describe('store - config: requestMriConfig', () => {
  const rootGetters = {
    getSelectedDataset: { id: 'dataset-1' },
    getText: (key: string) => key,
  }

  const freshState = () => ({ dataSourcesStatus: 'idle', configStatus: 'pending' })

  const run = (dispatch: ReturnType<typeof vi.fn>, state = freshState(), getters = rootGetters) => {
    const commit = vi.fn()
    const promise = configModule.actions.requestMriConfig({ state, dispatch, commit, rootGetters: getters } as never)
    return { commit, promise }
  }

  const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { response: { status } })

  beforeEach(() => {
    setFatalMessage.mockReset()
  })

  it('marks no dataset access, without a fatal message, on 403', async () => {
    const error = httpError(403)
    const { commit, promise } = run(vi.fn().mockRejectedValue(error))

    await expect(promise).rejects.toBe(error)

    expect(setFatalMessage).not.toHaveBeenCalled()
    expect(commit).toHaveBeenLastCalledWith(types.CONFIG_SET_STATUS, 'noAccess')
    expect(commit).not.toHaveBeenCalledWith(types.CONFIG_SET_STATUS, 'failed')
  })

  it('shows a generic load error for other failures', async () => {
    const { commit, promise } = run(vi.fn().mockRejectedValue(httpError(500)))

    await expect(promise).rejects.toThrow('HTTP 500')

    expect(setFatalMessage).toHaveBeenCalledWith({ message: 'MRI_PA_CONFIG_LOAD_FAILED' })
    expect(commit).toHaveBeenLastCalledWith(types.CONFIG_SET_STATUS, 'failed')
  })

  it('marks no config assigned, without a fatal message, when the data source has none', async () => {
    const { commit, promise } = run(vi.fn().mockResolvedValue({ data: [] }))

    await promise

    expect(setFatalMessage).not.toHaveBeenCalled()
    expect(commit).toHaveBeenLastCalledWith(types.CONFIG_SET_STATUS, 'noConfig')
  })

  it('marks the config loaded when the data source has exactly one', async () => {
    const { commit, promise } = run(vi.fn().mockResolvedValue({ data: [{}] }))
    await promise

    expect(commit).toHaveBeenLastCalledWith(types.CONFIG_SET_STATUS, 'loaded')
  })

  it('stays pending while the user picks one of several configs', async () => {
    const { commit, promise } = run(vi.fn().mockResolvedValue({ data: [{}, {}] }))
    await promise

    const statuses = commit.mock.calls.filter(([type]) => type === types.CONFIG_SET_STATUS).map(([, status]) => status)
    expect(statuses).toEqual(['pending'])
  })

  it('resets the status to pending before a new request', async () => {
    const { commit, promise } = run(vi.fn().mockResolvedValue({ data: [{}] }))
    await promise

    expect(commit).toHaveBeenCalledWith(types.CONFIG_SET_STATUS, 'pending')
  })

  describe('with no dataset id', () => {
    const noDataset = { ...rootGetters, getSelectedDataset: undefined }

    it('marks the dataset missing and checks the data sources instead of asking for a config', async () => {
      const dispatch = vi.fn().mockResolvedValue(undefined)
      const state = freshState()
      const { commit, promise } = run(dispatch, state, noDataset)
      await promise

      expect(commit).toHaveBeenCalledWith(types.CONFIG_SET_STATUS, 'noDataset')
      expect(dispatch).toHaveBeenCalledTimes(1)
      expect(dispatch).toHaveBeenCalledWith('fireGetDataSources')
      expect(setFatalMessage).not.toHaveBeenCalled()
    })

    it('does not check the data sources again once they are loaded', async () => {
      const dispatch = vi.fn()
      const { promise } = run(dispatch, { dataSourcesStatus: 'loaded', configStatus: 'noDataset' }, noDataset)
      await promise

      expect(dispatch).not.toHaveBeenCalled()
    })
  })
})

describe('store - config: getNoDataSourceAvailable', () => {
  const state = (overrides: Record<string, unknown>) => ({
    configStatus: 'pending',
    dataSourcesStatus: 'idle',
    dataSources: [],
    ...overrides,
  })
  const get = (s: ReturnType<typeof state>) => configModule.getters.getNoDataSourceAvailable(s as never)

  it('is true when the data source has no Data Exploration config', () => {
    expect(get(state({ configStatus: 'noConfig' }))).toBe(true)
  })

  it('is true when the user has no access to the selected data source', () => {
    expect(get(state({ configStatus: 'noAccess' }))).toBe(true)
  })

  it('is true when there is no dataset and the user can read no data source', () => {
    expect(get(state({ configStatus: 'noDataset', dataSourcesStatus: 'loaded' }))).toBe(true)
  })

  it('is false while the data source list is still loading, so the empty state does not flash', () => {
    expect(get(state({ configStatus: 'noDataset', dataSourcesStatus: 'loading' }))).toBe(false)
    expect(get(state({ configStatus: 'noDataset', dataSourcesStatus: 'idle' }))).toBe(false)
  })

  it('is false when the user has data sources and the dataset id has not arrived yet', () => {
    expect(
      get(state({ configStatus: 'noDataset', dataSourcesStatus: 'loaded', dataSources: [{ sourceKey: 'a' }] }))
    ).toBe(false)
  })

  it('is false while the config is pending, loaded or failed', () => {
    expect(get(state({ configStatus: 'pending' }))).toBe(false)
    expect(get(state({ configStatus: 'loaded' }))).toBe(false)
    expect(get(state({ configStatus: 'failed' }))).toBe(false)
  })

  it('is false when the data source check failed', () => {
    expect(get(state({ configStatus: 'noDataset', dataSourcesStatus: 'error' }))).toBe(false)
  })
})

describe('store - config: fireGetDataSources status', () => {
  it('ends in loaded on success', async () => {
    const commit = vi.fn()
    const dispatch = vi
      .fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: { datasetRoles: [] } })
    await configModule.actions.fireGetDataSources({ commit, dispatch } as never)

    expect(commit).toHaveBeenCalledWith(types.SET_DATA_SOURCES_STATUS, 'loading')
    expect(commit).toHaveBeenLastCalledWith(types.SET_DATA_SOURCES_STATUS, 'loaded')
  })

  const getText = (key: string) => key

  beforeEach(() => {
    setFatalMessage.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('ends in error on failure', async () => {
    const commit = vi.fn()
    const dispatch = vi.fn().mockRejectedValue(new Error('boom'))
    const state = { configStatus: 'pending' }
    await configModule.actions.fireGetDataSources({ state, commit, dispatch, rootGetters: { getText } } as never)

    expect(commit).toHaveBeenLastCalledWith(types.SET_DATA_SOURCES_STATUS, 'error')
    expect(commit).not.toHaveBeenCalledWith(types.CONFIG_SET_STATUS, 'failed')
    expect(setFatalMessage).not.toHaveBeenCalled()
  })

  it('shows a load error on failure when there is no dataset', async () => {
    const commit = vi.fn()
    const dispatch = vi.fn().mockRejectedValue(new Error('boom'))
    const state = { configStatus: 'noDataset' }
    await configModule.actions.fireGetDataSources({ state, commit, dispatch, rootGetters: { getText } } as never)

    expect(setFatalMessage).toHaveBeenCalledWith({ message: 'MRI_PA_CONFIG_LOAD_FAILED' })
    expect(commit).toHaveBeenCalledWith(types.CONFIG_SET_STATUS, 'failed')
  })

  it('shows a load error when a request already in flight fails after startup found no dataset', async () => {
    const commit = vi.fn()
    let rejectSources: (error: Error) => void = () => undefined
    const dispatch = vi.fn().mockImplementation(() => new Promise((_resolve, reject) => (rejectSources = reject)))
    const state = { configStatus: 'pending' }
    const pending = configModule.actions.fireGetDataSources({
      state,
      commit,
      dispatch,
      rootGetters: { getText },
    } as never)

    state.configStatus = 'noDataset'
    rejectSources(new Error('boom'))
    await pending

    expect(commit).toHaveBeenCalledWith(types.CONFIG_SET_STATUS, 'failed')
  })
})
