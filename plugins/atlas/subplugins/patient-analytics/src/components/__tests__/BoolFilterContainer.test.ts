import { shallowMount } from '@vue/test-utils'
import { createStore } from 'vuex'
import { vi } from 'vitest'
import BoolFilterContainer from '../BoolFilterContainer.vue'

describe('BoolFilterContainer.vue', () => {
  let actions: Record<string, ReturnType<typeof vi.fn>>

  const mountContainer = ({ showExclusion = false, showBooleanCondition = true } = {}) => {
    actions = {
      toggleFilterContainerBooleanCondition: vi.fn(),
      resetAllFilterCardEntryExit: vi.fn(),
      addFilterCard: vi.fn(),
      removeBoolFilterContainer: vi.fn(),
      reorderFilterCards: vi.fn(),
    }
    const store = createStore({
      state: {},
      getters: {
        getBoolFilterContainer: () => () => ({
          id: 'bfc2',
          props: { op: 'AND', filterCards: ['fc2'] },
        }),
        // The card belongs to the tab being shown, so the container is visible
        getFilterCard: () => () => ({ props: { excludeFilter: showExclusion } }),
        getMriFrontendConfig: () => ({ getFilterCards: () => [] }),
        getText: () => (key: string) => key,
      },
      actions,
    })
    return shallowMount(BoolFilterContainer as any, {
      global: { plugins: [store] },
      props: { id: 'bfc2', parentId: 'root', showExclusion, showBooleanCondition },
    })
  }

  describe('Inclusion tab', () => {
    it('shows the AND/OR toggle with the switch icon', () => {
      const wrapper = mountContainer()
      const toggle = wrapper.find('[data-testid="pa-boolean-condition-toggle"]')
      expect(toggle.exists()).toBe(true)
      expect(toggle.text()).toContain('MRI_PA_AND')
      expect(toggle.find('app-icon-stub[icon="synchronize"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="pa-boolean-condition-readonly"]').exists()).toBe(false)
    })

    it('changes the boolean condition when the toggle is clicked', async () => {
      const wrapper = mountContainer()
      await wrapper.find('[data-testid="pa-boolean-condition-toggle"]').trigger('click')
      expect(actions.toggleFilterContainerBooleanCondition).toHaveBeenCalledTimes(1)
    })
  })

  describe('Exclusion tab', () => {
    it('shows a read-only AND indicator without the switch icon', () => {
      const wrapper = mountContainer({ showExclusion: true })
      const indicator = wrapper.find('[data-testid="pa-boolean-condition-readonly"]')
      expect(indicator.exists()).toBe(true)
      expect(indicator.text()).toBe('MRI_PA_AND')
      expect(indicator.element.tagName).toBe('SPAN')
      expect(indicator.find('app-icon-stub').exists()).toBe(false)
      expect(wrapper.find('[data-testid="pa-boolean-condition-toggle"]').exists()).toBe(false)
    })

    it('does not change the boolean condition when the indicator is clicked', async () => {
      const wrapper = mountContainer({ showExclusion: true })
      await wrapper.find('[data-testid="pa-boolean-condition-readonly"]').trigger('click')
      expect(actions.toggleFilterContainerBooleanCondition).not.toHaveBeenCalled()
    })
  })

  it.each([false, true])('shows no indicator on the first container (showExclusion=%s)', showExclusion => {
    const wrapper = mountContainer({ showExclusion, showBooleanCondition: false })
    expect(wrapper.find('[data-testid="pa-boolean-condition-toggle"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pa-boolean-condition-readonly"]').exists()).toBe(false)
  })
})
