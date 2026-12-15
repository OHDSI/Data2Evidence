import type { Store } from 'vuex'
import { usePortalContextStore } from '@/stores/portalContext'
import { SET_DATASET_RELOAD_IN_PROGRESS, SET_ACTIVE_BOOKMARK, RESET_ALL_BOOKMARKS } from '@/store/mutation-types'

type PortalContextLike = ReturnType<typeof usePortalContextStore>

export function installDatasetChangeWatcher(portalContext: PortalContextLike, vuexStore: Store<unknown>): () => void {
  let previousDatasetId = portalContext.datasetId
  let previousReleaseId = portalContext.releaseId
  let latestRequestId = 0

  const reloadForDatasetChange = async (datasetId: string, releaseId: string) => {
    latestRequestId += 1
    const requestId = latestRequestId

    vuexStore.commit(SET_DATASET_RELOAD_IN_PROGRESS, { datasetReloadInProgress: true })
    vuexStore.commit(SET_ACTIVE_BOOKMARK, null)
    vuexStore.commit(RESET_ALL_BOOKMARKS)

    const isStale = () => requestId !== latestRequestId
    let bookmarksLoaded: Promise<unknown> | undefined

    try {
      await vuexStore.dispatch('setDataset', datasetId)
      if (isStale()) {
        return
      }

      await vuexStore.dispatch('setDatasetReleaseId', releaseId)
      if (isStale()) {
        return
      }

      vuexStore.commit('RESET_DATASET_CACHE')

      // The cohort list request does not need the config, only its processing does,
      // so both go out together. The list grows with every saved exploration and is
      // by far the slower of the two.
      const configReady = vuexStore.dispatch('requestMriConfig')
      bookmarksLoaded = vuexStore.dispatch('refreshBookmarksForDatasetSwitch', { configReady })
      // Handled below, after the overlay; this only stops a config failure from
      // reporting the list's rejection as unhandled in between.
      bookmarksLoaded.catch(() => {})

      await configReady
    } catch (error) {
      if (!isStale()) {
        console.error('[datasetWatcher] Config reload on dataset change failed', error)
      }
    } finally {
      // The overlay only covers the config load. RESET_ALL_BOOKMARKS above already
      // dropped the previous dataset's cohorts, so the Explorations page shows its
      // own spinner until the new list arrives, and the rest of the page (the data
      // source switch, "Start new exploration") is usable in the meantime.
      if (!isStale()) {
        vuexStore.commit(SET_DATASET_RELOAD_IN_PROGRESS, { datasetReloadInProgress: false })
      }
    }

    try {
      await bookmarksLoaded
    } catch (error) {
      // fireBookmarkQuery has already put the list into its error state.
      if (!isStale()) {
        console.error('[datasetWatcher] Cohort list reload on dataset change failed', error)
      }
    }
  }

  const lastLoadedDatasetId = (vuexStore.getters?.getSelectedDataset as { id?: string } | undefined)?.id
  if (lastLoadedDatasetId && lastLoadedDatasetId !== portalContext.datasetId) {
    void reloadForDatasetChange(portalContext.datasetId, portalContext.releaseId)
  }

  return portalContext.$subscribe((_mutation, state) => {
    const datasetId = state.datasetId
    const releaseId = state.releaseId

    if (datasetId === previousDatasetId && releaseId === previousReleaseId) {
      return
    }

    previousDatasetId = datasetId
    previousReleaseId = releaseId
    void reloadForDatasetChange(datasetId, releaseId)
  })
}
