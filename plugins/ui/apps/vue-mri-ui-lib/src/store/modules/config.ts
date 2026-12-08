// tslint:disable:no-shadowed-variable
import ChartConfigService from '../../lib/ChartConfigService'
import MriFrontEndConfig from '../../lib/MriFrontEndConfig'
import * as types from '../mutation-types'
import { usePortalContext } from '@/composables/usePortalContext'
import { useNotificationStore } from '../../stores/notifications'

let chartConfigServiceInstance
// let mriFrontendConfigInstance;
let configRequestPromise: Promise<any> | null = null
const analyticsEndpoint = '/analytics-svc/pa/services/analytics.xsjs'
const STUDY_RESEARCHER_ROLE = 'STUDY_RESEARCHER'

const getResearcherDatasetIds = (roles: unknown): Set<string> => {
  const datasetRoles = (roles as { datasetRoles?: unknown } | null)?.datasetRoles
  if (!Array.isArray(datasetRoles)) return new Set()
  return new Set(
    datasetRoles
      .filter(datasetRole => datasetRole?.role === STUDY_RESEARCHER_ROLE)
      .map(datasetRole => datasetRole.datasetId)
      .filter((datasetId): datasetId is string => typeof datasetId === 'string')
  )
}

// initial state
const state = {
  mriFrontendConfigInstance: null,
  chartConfigServiceInstance: null,
  mriconfig: {
    meta: {
      configId: '',
      configName: '',
    },
  },
  assignments: [],
  configSelection: {
    show: false,
  },
  hasAssignedConfig: false,
  noConfigAssigned: false,
  noDatasetAccess: false,
  configLoadFailed: false,
  noDataset: false,
  selectedDatasetId: {},
  selectedDatasetVersion: '',
  // The data sources this user can read, from /d2e-webapi/source/sources. Held
  // to turn a dataset id into a name for display: `setDataset` commits
  // `{ id }` and nothing else, so the id is all the app otherwise knows.
  dataSources: [],
  dataSourcesStatus: 'idle',
}

// default release version
const defaultRelease = {
  id: 0,
  name: 'Select Release',
  releaseDate: '',
}

// getters
const getters = {
  getMriConfig: state => state.mriconfig,
  getConfigSelectionDialogState: state => state.configSelection,
  getMriFrontendConfig: state => state.mriFrontendConfigInstance,
  getChartConfigService: state => state.chartConfigServiceInstance,
  getConfigs: state => state.assignments,
  getHasAssignedConfig: state => state.hasAssignedConfig,
  getConfigLoadFailed: state => state.configLoadFailed,
  getNoDataSourceAvailable: state =>
    state.noConfigAssigned ||
    state.noDatasetAccess ||
    (state.noDataset && state.dataSourcesStatus === 'loaded' && state.dataSources.length === 0),
  getSelectedPAConfigId: state => state.mriconfig.meta.configId,
  getSelectedDataset: state => state.selectedDataset,
  getSelectedDatasetVersion: state => state.selectedDatasetVersion,
  getDataSources: state => state.dataSources,
  /**
   * The active data source's display name, or its id when the name is not
   * known yet.
   *
   * The id is a UUID, so it is not something to show a user. It stays as the
   * fallback rather than an empty string, because the source list is fetched
   * asynchronously and can legitimately fail — an id reads badly but still
   * tells the user which source they are on.
   */
  getSelectedDatasetName: state => {
    const id = state.selectedDataset?.id
    if (!id) return ''
    const match = state.dataSources.find(source => source.sourceKey === id)
    return match?.sourceName || id
  },
}

// actions
const actions = {
  requestMriConfig({ state, dispatch, commit, rootGetters }) {
    if (configRequestPromise) {
      return configRequestPromise
    }
    // Skip fetch while no dataset is selected yet — the backend endpoint
    // requires datasetId/tokenDatasetCode and returns 400 otherwise. The
    // dataset change watcher re-fires this action once a real id arrives.
    if (!rootGetters.getSelectedDataset?.id) {
      console.debug('[config] requestMriConfig skipped: no datasetId yet')
      commit(types.CONFIG_SET_NO_DATASET, true)
      if (state.dataSourcesStatus === 'loading' || state.dataSourcesStatus === 'loaded') {
        return Promise.resolve(null)
      }
      return dispatch('fireGetDataSources').then(() => {
        if (state.dataSourcesStatus === 'error' && state.noDataset) {
          useNotificationStore().setFatalMessage({ message: rootGetters.getText('MRI_PA_CONFIG_LOAD_FAILED') })
          commit(types.CONFIG_SET_LOAD_FAILED, true)
        }
        return null
      })
    }
    const processData = aData => {
      if (aData.length === 0) {
        commit(types.CONFIG_SET_HAS_ASSIGNED, false)
        commit(types.CONFIG_SET_NO_CONFIG_ASSIGNED, true)
      } else if (aData.length > 1) {
        commit(types.CONFIG_SET_LIST, aData)
        commit(types.CONFIG_SET_CONFIG_SELECTION, { show: true })
        commit(types.CONFIG_SET_HAS_ASSIGNED, false)
      } else if (aData.length === 1) {
        aData[0].selected = true
        dispatch('setupFrontendConfig', aData[0])
        dispatch('resetChartProperties')
        commit(types.CONFIG_SET, aData[0])
        commit(types.CONFIG_SET_HAS_ASSIGNED, true)
      }
    }
    commit(types.CONFIG_SET_HAS_ASSIGNED, false)
    commit(types.CONFIG_SET_NO_CONFIG_ASSIGNED, false)
    commit(types.CONFIG_SET_NO_DATASET_ACCESS, false)
    commit(types.CONFIG_SET_LOAD_FAILED, false)
    commit(types.CONFIG_SET_NO_DATASET, false)
    configRequestPromise = dispatch('ajaxAuth', {
      method: 'get',
      url: `${analyticsEndpoint}?action=getMyConfig${
        rootGetters.getSelectedDataset.id ? `&datasetId=${rootGetters.getSelectedDataset.id}` : ''
      }`,
    })
      .then(response => {
        const aData = response.data
        processData(aData)
        return aData[0]
      })
      .catch(error => {
        if (error?.response?.status === 403) {
          commit(types.CONFIG_SET_NO_DATASET_ACCESS, true)
        } else {
          useNotificationStore().setFatalMessage({ message: rootGetters.getText('MRI_PA_CONFIG_LOAD_FAILED') })
          commit(types.CONFIG_SET_LOAD_FAILED, true)
        }
        throw error
      })
      .finally(() => {
        configRequestPromise = null
      })
    return configRequestPromise
  },
  setupFrontendConfig({ dispatch, commit }, config) {
    MriFrontEndConfig.createFrontendConfig(config)
    const mriFrontendConfigInstance = MriFrontEndConfig.getFrontendConfig()
    chartConfigServiceInstance = new ChartConfigService(MriFrontEndConfig.getFrontendConfig())
    commit(types.CONFIG_SET_ALL, {
      mriFrontendConfigInstance,
      chartConfigServiceInstance,
    })
  },
  requestConfigList({ dispatch, commit }, datasetId) {
    return dispatch('ajaxAuth', {
      method: 'get',
      url: `${analyticsEndpoint}?action=getMyConfigList${datasetId ? `&datasetId=${datasetId}` : ''}`,
    }).then(response => {
      commit(types.CONFIG_SET_LIST, response.data)
    })
  },
  requestFrontendConfig({ dispatch, commit }, { configId, configVersion }) {
    commit(types.CONFIG_SET_HAS_ASSIGNED, false)
    return dispatch('ajaxAuth', {
      url: analyticsEndpoint,
      params: {
        configId,
        configVersion,
        action: 'getFrontendConfig',
      },
    }).then(response => {
      dispatch('queryReset')
      dispatch('setupFrontendConfig', response.data)
      dispatch('resetChartProperties')
      commit(types.CONFIG_SET, response.data)
      commit(types.CONFIG_SET_HAS_ASSIGNED, true)
    })
  },
  toggleConfigSelectionDialog({ state, commit }) {
    commit(types.CONFIG_SET_CONFIG_SELECTION, {
      show: !state.configSelection.show,
    })
  },
  clearDefault({ dispatch }) {
    return dispatch('ajaxAuth', {
      url: analyticsEndpoint,
      params: {
        action: 'clearDefault',
      },
    })
  },
  setDefault({ dispatch, commit }, { configId, configVersion }) {
    return dispatch('ajaxAuth', {
      url: analyticsEndpoint,
      params: {
        configId,
        configVersion,
        action: 'setDefault',
      },
    })
  },
  setDataset({ commit }, dataset) {
    const datasetId = usePortalContext().datasetId
    commit(types.SET_SELECTED_DATASET, { id: datasetId })
  },
  setDatasetReleaseId({ commit }) {
    const releaseId = usePortalContext().releaseId
    commit(types.SET_SELECTED_DATASET_RELEASE_ID, releaseId)
  },
  /**
   * Fetch the data sources, so a dataset id can be shown as its name.
   *
   * `/d2e-webapi` rather than `/WebAPI`. Both return the same
   * `sourceKey` to `sourceName` mapping, and `sourceKey` is the dataset id
   * this app already holds, but `/d2e-webapi` is the base every live call in
   * this application already uses, so its auth is proven in both the portal
   * and the Atlas mount. `/WebAPI` is called nowhere outside deprecated code,
   * and it answers an unauthorised request with `200 []` rather than a 401 —
   * a silent empty list is a worse failure for a name lookup than a loud one.
   *
   * Failure is not surfaced to the user. The getter falls back to the id.
   */
  async fireGetDataSources({ commit, dispatch }) {
    commit(types.SET_DATA_SOURCES, [])
    commit(types.SET_DATA_SOURCES_STATUS, 'loading')
    try {
      const [sourcesResponse, rolesResponse] = await Promise.all([
        dispatch('ajaxAuth', { method: 'get', url: '/d2e-webapi/source/sources' }),
        dispatch('ajaxAuth', { method: 'get', url: '/usermgmt/api/me/roles' }),
      ])
      const sources = Array.isArray(sourcesResponse?.data) ? sourcesResponse.data : []
      const researcherDatasetIds = getResearcherDatasetIds(rolesResponse?.data)
      commit(
        types.SET_DATA_SOURCES,
        sources.filter(source => researcherDatasetIds.has(source?.sourceKey))
      )
      commit(types.SET_DATA_SOURCES_STATUS, 'loaded')
    } catch (error) {
      console.error('[config] Could not load the data sources; names fall back to ids', error)
      commit(types.SET_DATA_SOURCES, [])
      commit(types.SET_DATA_SOURCES_STATUS, 'error')
    }
  },
}

// mutations
const mutations = {
  [types.CONFIG_SET](moduleState, mriconfig) {
    moduleState.mriconfig = mriconfig
  },
  [types.CONFIG_SET_CONFIG_SELECTION](moduleState, configSelection) {
    moduleState.configSelection = {
      ...moduleState.configSelection,
      ...configSelection,
    }
  },
  [types.CONFIG_SET_LIST](moduleState, list) {
    moduleState.assignments = list
  },
  [types.CONFIG_SET_HAS_ASSIGNED](moduleState, hasAssignedConfig) {
    moduleState.hasAssignedConfig = hasAssignedConfig
  },
  [types.CONFIG_SET_NO_CONFIG_ASSIGNED](moduleState, noConfigAssigned) {
    moduleState.noConfigAssigned = noConfigAssigned
  },
  [types.CONFIG_SET_NO_DATASET_ACCESS](moduleState, noDatasetAccess) {
    moduleState.noDatasetAccess = noDatasetAccess
  },
  [types.CONFIG_SET_LOAD_FAILED](moduleState, configLoadFailed) {
    moduleState.configLoadFailed = configLoadFailed
  },
  [types.SET_DATA_SOURCES_STATUS](moduleState, status) {
    moduleState.dataSourcesStatus = status
  },
  [types.CONFIG_SET_NO_DATASET](moduleState, noDataset) {
    moduleState.noDataset = noDataset
  },
  [types.SET_SELECTED_DATASET](moduleState, dataset) {
    moduleState.selectedDataset = dataset
  },
  [types.SET_DATA_SOURCES](moduleState, dataSources) {
    moduleState.dataSources = dataSources
  },
  [types.SET_SELECTED_DATASET_RELEASE_ID](moduleState, selectedDatasetReleaseId) {
    moduleState.selectedDatasetReleaseId = selectedDatasetReleaseId
  },
  [types.CONFIG_SET_ALL](moduleState, { mriFrontendConfigInstance, chartConfigServiceInstance }) {
    moduleState.mriFrontendConfigInstance = mriFrontendConfigInstance
    moduleState.chartConfigServiceInstance = chartConfigServiceInstance
  },
}

export default {
  state,
  getters,
  actions,
  mutations,
}
