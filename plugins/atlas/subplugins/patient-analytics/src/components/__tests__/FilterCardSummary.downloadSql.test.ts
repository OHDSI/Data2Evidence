import { shallowMount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createStore } from 'vuex'
import FilterCardSummary from '../FilterCardSummary.vue'
import { pickSaveTarget, writeBlobToSaveTarget } from '../../utils/saveFile'

const setToastMessage = vi.fn()

vi.mock('../../stores/notifications', () => ({
  useNotificationStore: () => ({ setToastMessage }),
}))

vi.mock('../../utils/saveFile', () => ({
  pickSaveTarget: vi.fn(),
  writeBlobToSaveTarget: vi.fn(),
}))

const mountSummary = (sql: string | undefined) => {
  const store = createStore({
    getters: {
      getText: () => (key: string) => key,
      getResponse: () => () => ({ data: { sql } }),
      getActiveBookmark: () => ({ bookmarkname: 'My cohort' }),
      getBookmarksData: () => ({}),
      getMriFrontendConfig: () => ({ _internalConfig: { panelOptions: {} } }),
      getAxis: () => () => ({}),
      getFilterCard: () => () => ({}),
    },
  })
  return shallowMount(FilterCardSummary, { global: { plugins: [store] } })
}

describe('FilterCardSummary Download SQL', () => {
  beforeEach(() => {
    setToastMessage.mockClear()
    vi.mocked(pickSaveTarget).mockReset()
    vi.mocked(writeBlobToSaveTarget).mockReset()
  })

  it('shows the success toast only after the file has been written', async () => {
    let finishWrite: () => void = () => undefined
    vi.mocked(pickSaveTarget).mockResolvedValue({ kind: 'fallback', fileName: 'My cohort.sql' })
    vi.mocked(writeBlobToSaveTarget).mockReturnValue(new Promise<void>(resolve => (finishWrite = resolve)))
    const wrapper = mountSummary('SELECT 1')

    const pending = (wrapper.vm as any).onClickDownloadSql()
    await vi.waitFor(() => expect(writeBlobToSaveTarget).toHaveBeenCalled())

    expect(pickSaveTarget).toHaveBeenCalledWith('My cohort.sql', 'sql')
    expect(setToastMessage).not.toHaveBeenCalled()

    finishWrite()
    await pending

    expect(setToastMessage).toHaveBeenCalledTimes(1)
    expect(setToastMessage).toHaveBeenCalledWith({ text: 'MRI_PA_FILTER_SUMMARY_SQL_DOWNLOADED' })
  })

  it('shows no toast when the user cancels the save dialog', async () => {
    vi.mocked(pickSaveTarget).mockResolvedValue(null)
    const wrapper = mountSummary('SELECT 1')

    await (wrapper.vm as any).onClickDownloadSql()

    expect(writeBlobToSaveTarget).not.toHaveBeenCalled()
    expect(setToastMessage).not.toHaveBeenCalled()
  })

  it('shows the failure toast when writing the file fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(pickSaveTarget).mockResolvedValue({ kind: 'fallback', fileName: 'My cohort.sql' })
    vi.mocked(writeBlobToSaveTarget).mockRejectedValue(new Error('disk full'))
    const wrapper = mountSummary('SELECT 1')

    await (wrapper.vm as any).onClickDownloadSql()

    expect(setToastMessage).toHaveBeenCalledWith({ text: 'MRI_PA_FILTER_SUMMARY_SQL_DOWNLOAD_FAILED' })
  })

  it('does not open the save dialog when there is no SQL yet', async () => {
    const wrapper = mountSummary(undefined)

    await (wrapper.vm as any).onClickDownloadSql()

    expect(pickSaveTarget).not.toHaveBeenCalled()
    expect(setToastMessage).toHaveBeenCalledWith({ text: 'MRI_PA_FILTER_SUMMARY_SQL_DOWNLOAD_FAILED' })
  })
})
