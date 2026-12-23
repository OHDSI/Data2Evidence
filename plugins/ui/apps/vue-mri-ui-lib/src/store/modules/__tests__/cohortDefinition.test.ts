import { vi, describe, expect, it, beforeEach } from 'vitest'

const setToastMessage = vi.fn()
const setAlertMessage = vi.fn()

vi.mock('@/stores/notifications', () => ({
  useNotificationStore: () => ({ setToastMessage, setAlertMessage }),
}))

import cohortDefinitionModule from '../cohortDefinition'

const context = (dispatch: ReturnType<typeof vi.fn>) => ({
  commit: vi.fn(),
  dispatch,
  getters: { getText: (key: string) => key },
  rootGetters: { getSelectedDataset: { id: 'd1' }, getText: (key: string) => key },
})

describe('store - cohortDefinition', () => {
  beforeEach(() => {
    setToastMessage.mockClear()
    setAlertMessage.mockClear()
  })

  describe('fireCreateAtlasCohortDefinitionQuery', () => {
    it('shows no success toast', async () => {
      const dispatch = vi.fn().mockResolvedValue({ data: { id: 1 } })
      await cohortDefinitionModule.actions.fireCreateAtlasCohortDefinitionQuery(context(dispatch), {
        content: { id: 0 },
      })
      expect(setToastMessage).not.toHaveBeenCalled()
    })

    it('shows an alert and rethrows on error', async () => {
      const dispatch = vi.fn().mockRejectedValue(new Error('boom'))
      await expect(
        cohortDefinitionModule.actions.fireCreateAtlasCohortDefinitionQuery(context(dispatch), {
          content: { id: 0 },
        })
      ).rejects.toThrow('boom')
      expect(setAlertMessage).toHaveBeenCalledWith({ message: 'MRI_PA_CREATE_ATLAS_COHORT_DEFINITION_ERROR' })
    })
  })

  describe('module actions', () => {
    it('has no fireD2EToAtlasCohortDefinitionQuery', () => {
      expect(cohortDefinitionModule.actions).not.toHaveProperty('fireD2EToAtlasCohortDefinitionQuery')
    })
  })
})
