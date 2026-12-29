import { vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('axios')
// drilldown loads plotly with a dynamic import, so the chart chunk stays out of
// the single-spa entry. vi.mock intercepts the dynamic specifier too.
const plotlyUpdate = vi.fn()
vi.mock('@/lib/CustomPlotly', () => ({ default: { update: plotlyUpdate } }))
vi.mock('@/store', () => ({
  default: {
    getters: {},
    dispatch: vi.fn(),
    commit: vi.fn(),
  },
}))

import queryModule from '@/store/modules/query'
import * as types from '@/store/mutation-types'
import KeyCounter from '@/lib/utils/KeyCounter'
import DateUtils from '@/utils/DateUtils'

function buildMockMriFrontendConfig(
  filterCards: Record<string, { name: string; attributes: Array<{ key: string; type: string; name: string }> }> = {}
) {
  const makeAttrConfig = (attr: { key: string; type: string; name: string }) => ({
    getConfigKey: () => attr.key,
    getType: () => attr.type,
    getName: () => attr.name,
    isInitialInFilterCard: () => true,
    getDomainFilter: () => null,
    getStandardConceptCodeFilter: () => null,
  })

  const makeFilterCardConfig = (
    path: string,
    config: { name: string; attributes: Array<{ key: string; type: string; name: string }> }
  ) => ({
    getName: () => config.name,
    getConfigPath: () => path,
    hasAnnotation: () => false,
    isBasicData: () => path === 'patient',
    getFilterAttributes: () => config.attributes.map(makeAttrConfig),
  })

  return {
    getFilterCardByPath: (path: string) => {
      const config = filterCards[path]
      if (!config) {
        return {
          getName: () => path,
          getConfigPath: () => path,
          hasAnnotation: () => false,
          isBasicData: () => false,
          getFilterAttributes: () => [],
        }
      }
      return makeFilterCardConfig(path, config)
    },
    getUnmodified: () => ({}),
    getFilterCards: () => Object.entries(filterCards).map(([path, config]) => makeFilterCardConfig(path, config)),
    getPaConfigId: () => 'test-config-id',
    getPaConfigVersion: () => 'A',
  }
}

function buildToggleContext(state: { model: { result: string; entities: Record<string, Record<string, any>> } }) {
  const dispatch = vi.fn()
  return {
    dispatch,
    context: {
      commit: vi.fn(),
      dispatch,
      getters: {
        getBoolContainer: (id: string) =>
          state.model.entities.boolContainers[id] || { props: { boolfiltercontainers: [] } },
        getBoolFilterContainer: (id: string) =>
          state.model.entities.boolFilterContainers[id] || { props: { filterCards: [] } },
        getEntities: state.model.entities,
        getBoolContainerRoot: () => state.model.result,
      },
    },
  }
}

describe('store - query', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    KeyCounter.getKeyCountingStrategy('default', 1)
  })

  describe('actions', () => {
    describe('drilldown', () => {
      it('dispatches datetime constraints when selected values come from chart-formatted datetime strings', async () => {
        const dispatch = vi.fn()
        const context = {
          rootGetters: {
            getMriFrontendConfig: {
              getAttributeByPath: (id: string) => ({
                getType: () => (id === 'patient.attributes.start_datetime' ? 'datetime' : 'text'),
              }),
            },
          },
          getters: {
            getPlotlyElement: null,
          },
          dispatch,
        }

        await queryModule.actions.drilldown(context as any, {
          aSelectedData: [
            {
              id: 'patient.attributes.start_datetime',
              value: '2025-09-30 14:30:00',
            },
          ],
        })

        expect(dispatch).toHaveBeenCalledWith(
          'updateDateConstraintValue',
          expect.objectContaining({
            constraintId: 'patient.attributes.start_datetime',
            fromDateValue: expect.any(Date),
            toDateValue: expect.any(Date),
          })
        )
      })

      it('keeps selected calendar day for time drilldown values', async () => {
        const dispatch = vi.fn()
        const context = {
          rootGetters: {
            getMriFrontendConfig: {
              getAttributeByPath: () => ({
                getType: () => 'time',
              }),
            },
          },
          getters: {
            getPlotlyElement: null,
          },
          dispatch,
        }

        await queryModule.actions.drilldown(context as any, {
          aSelectedData: [
            {
              id: 'patient.attributes.admission_date',
              value: '1976-02-21',
            },
            {
              id: 'patient.attributes.admission_date',
              value: '1976-03-20',
            },
          ],
        })

        expect(dispatch).toHaveBeenCalledWith(
          'updateDateConstraintValue',
          expect.objectContaining({
            constraintId: 'patient.attributes.admission_date',
            fromDateValue: expect.any(Date),
            toDateValue: expect.any(Date),
          })
        )

        const payload = dispatch.mock.calls.find(([action]) => action === 'updateDateConstraintValue')?.[1]
        expect(payload.fromDateValue).toBeInstanceOf(Date)
        expect(payload.toDateValue).toBeInstanceOf(Date)
        expect(DateUtils.displayDateFormat(payload.fromDateValue)).toBe('1976-02-21')
        expect(DateUtils.displayDateFormat(payload.toDateValue)).toBe('1976-03-20')
      })

      const rangeSelected = async (values: Array<string | number>) => {
        const dispatch = vi.fn()
        await queryModule.actions.drilldown(
          {
            rootGetters: { getMriFrontendConfig: { getAttributeByPath: () => ({ getType: () => 'num' }) } },
            getters: { getPlotlyElement: null },
            dispatch,
          } as any,
          { aSelectedData: values.map(value => ({ id: 'patient.attributes.age', value })) }
        )
        return dispatch.mock.calls.find(([action]) => action === 'updateConstraintValue')?.[1].value
      }

      it.each([
        ['50 - 60', 50, 60],
        ['(-10) - 0', -10, 0],
        ['0.5 - 1', 0.5, 1],
      ])('includes the lower edge of the selected bin %s and leaves out the upper edge', async (label, from, to) => {
        expect(await rangeSelected([label])).toEqual([
          {
            and: [
              { op: '>=', value: from },
              { op: '<', value: to },
            ],
          },
        ])
      })

      it('keeps the decimals of a selected single value', async () => {
        expect(await rangeSelected(['1.5'])).toEqual([{ op: '=', value: 1.5 }])
      })

      it('clears the plotly selection through the lazily imported chart module', async () => {
        plotlyUpdate.mockClear()
        const dispatch = vi.fn()
        const dispatchEvent = vi.fn()
        const plotlyElement = { dispatchEvent }
        const context = {
          rootGetters: {
            getMriFrontendConfig: {
              getAttributeByPath: () => ({ getType: () => 'text' }),
            },
          },
          getters: { getPlotlyElement: plotlyElement },
          dispatch,
        }

        await queryModule.actions.drilldown(context as any, {
          aSelectedData: [{ id: 'patient.attributes.gender', value: 'Female' }],
        })

        expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'plotly_deselect' }))
        expect(plotlyUpdate).toHaveBeenCalledWith(plotlyElement, {}, { selections: [] })
      })
    })

    describe('fireQuery', () => {
      const fire = async (options: Record<string, unknown>, request: Promise<unknown>) => {
        const commit = vi.fn()
        const run = queryModule.actions.fireQuery(
          {
            commit,
            dispatch: () => request,
            getters: { getText: (key: string) => key },
            rootGetters: { getSelectedDatasetVersion: null, getActiveChart: 'stacked' },
          } as any,
          { params: { datasetId: 'd1' }, url: '/report', ...options } as any
        )
        await run.catch(() => undefined)
        return { commit, run }
      }

      it('stores the chart response, which holds the SQL to download', async () => {
        const data = { sql: 'SELECT 1', data: [] }
        const { commit } = await fire({}, Promise.resolve({ data }))
        expect(commit).toHaveBeenCalledWith(types.RESPONSE_SET, { response: { data } })
      })

      it('keeps the chart response and selection when a report is loaded', async () => {
        const data = { data: [] }
        const { commit, run } = await fire({ keepChartState: true }, Promise.resolve({ data }))
        expect(await run).toEqual(data)
        expect(commit).not.toHaveBeenCalled()
      })

      it('keeps the chart response when a report fails, and passes the error on', async () => {
        const { commit, run } = await fire({ keepChartState: true }, Promise.reject(new Error('report failed')))
        await expect(run).rejects.toThrow('report failed')
        expect(commit).not.toHaveBeenCalled()
      })
    })

    describe('addFilterCard', () => {
      it('adds a visit filter card to a new BoolFilterContainer', async () => {
        const state = {
          model: {
            result: 'bc-root',
            entities: {
              boolContainers: {
                'bc-root': { id: 'bc-root', props: { type: 'boolcontainer', boolfiltercontainers: ['bfc-basic'] } },
              },
              boolFilterContainers: {
                'bfc-basic': {
                  id: 'bfc-basic',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient'] },
                },
              },
              filterCards: {
                patient: {
                  id: 'patient',
                  props: { key: 'patient', name: 'Basic Data', excludeFilter: false, constraints: [] },
                },
              } as Record<string, any>,
              constraints: {},
            },
          },
        }

        const mriFrontendConfig = buildMockMriFrontendConfig({
          'patient.interactions.visit': {
            name: 'Visit',
            attributes: [{ key: 'visitconceptset', type: 'text', name: 'Visit Concept Set' }],
          },
        })

        const commit = vi.fn((type, payload) => {
          if (type === types.FILTERCARD_ADD && payload.filterCardsToAdd) {
            Object.assign(state.model.entities.filterCards, payload.filterCardsToAdd)
          }
        })
        const dispatch = vi.fn()
        const getters = {
          getBoolContainer: (id: string) =>
            state.model.entities.boolContainers[id] || { props: { boolfiltercontainers: [] } },
          getBoolFilterContainer: (id: string) =>
            state.model.entities.boolFilterContainers[id] || { props: { filterCards: [] } },
          getEntities: state.model.entities,
          getBoolContainerRoot: () => state.model.result,
          getMriFrontendConfig: mriFrontendConfig,
          isVariantConstraint: () => false,
          getVariantFilterCards: [],
          getFilterCard: (id: string) => state.model.entities.filterCards[id],
          getText: (key: string) => key,
        }

        await queryModule.actions.addFilterCard({ getters, commit, dispatch } as any, {
          boolFilterContainerId: undefined,
          configPath: 'patient.interactions.visit',
        })

        const setBoolContainerCall = dispatch.mock.calls.find(([action]) => action === 'setBoolContainerState')
        expect(setBoolContainerCall).toBeTruthy()
        expect(setBoolContainerCall[1].props.boolfiltercontainers).toHaveLength(2)

        const filterCardAddCall = commit.mock.calls.find(([type]) => type === types.FILTERCARD_ADD)
        expect(filterCardAddCall).toBeTruthy()
        const addedCard = filterCardAddCall[1].filterCardsToAdd[Object.keys(filterCardAddCall[1].filterCardsToAdd)[0]]
        expect(addedCard.props.key).toBe('patient.interactions.visit')
        expect(addedCard.props.name).toBe('Visit A')
        expect(addedCard.props.excludeFilter).toBe(false)
      })
    })

    describe('toggleFilterContainerBooleanCondition', () => {
      it('merges two visit groups when toggling AND to OR', () => {
        const state = {
          model: {
            result: 'bc-root',
            entities: {
              boolContainers: {
                'bc-root': {
                  id: 'bc-root',
                  props: { type: 'boolcontainer', boolfiltercontainers: ['bfc-basic', 'bfc-visit1', 'bfc-visit2'] },
                },
              },
              boolFilterContainers: {
                'bfc-basic': {
                  id: 'bfc-basic',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient'] },
                },
                'bfc-visit1': {
                  id: 'bfc-visit1',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient.interactions.visit.1'] },
                },
                'bfc-visit2': {
                  id: 'bfc-visit2',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient.interactions.visit.2'] },
                },
              },
              filterCards: {
                patient: {
                  id: 'patient',
                  props: { key: 'patient', name: 'Basic Data', excludeFilter: false, constraints: [] },
                },
                'patient.interactions.visit.1': {
                  id: 'patient.interactions.visit.1',
                  props: { key: 'patient.interactions.visit', name: 'Visit A', excludeFilter: false, constraints: [] },
                },
                'patient.interactions.visit.2': {
                  id: 'patient.interactions.visit.2',
                  props: { key: 'patient.interactions.visit', name: 'Visit B', excludeFilter: false, constraints: [] },
                },
              },
              constraints: {},
            },
          },
        }

        const { dispatch, context } = buildToggleContext(state)

        queryModule.actions.toggleFilterContainerBooleanCondition(context as any, {
          filterContainerId: 'bfc-visit2',
          operator: 'OR',
          parentId: 'bc-root',
        })

        const boolContainerModel = dispatch.mock.calls.find(([action]) => action === 'setBoolContainerState')![1]
        expect(boolContainerModel.props.boolfiltercontainers).toHaveLength(2)

        const mergedContainer = boolContainerModel.props.boolfiltercontainers[1]
        const mergedCardIds = mergedContainer.props.filterCards.map((fc: any) => fc.id)
        expect(mergedCardIds).toContain('patient.interactions.visit.1')
        expect(mergedCardIds).toContain('patient.interactions.visit.2')
      })

      it('merges visit group into basic data group when toggling AND to OR', () => {
        const state = {
          model: {
            result: 'bc-root',
            entities: {
              boolContainers: {
                'bc-root': {
                  id: 'bc-root',
                  props: { type: 'boolcontainer', boolfiltercontainers: ['bfc-basic', 'bfc-visit'] },
                },
              },
              boolFilterContainers: {
                'bfc-basic': {
                  id: 'bfc-basic',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient'] },
                },
                'bfc-visit': {
                  id: 'bfc-visit',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient.interactions.visit.1'] },
                },
              },
              filterCards: {
                patient: {
                  id: 'patient',
                  props: { key: 'patient', name: 'Basic Data', excludeFilter: false, constraints: [] },
                },
                'patient.interactions.visit.1': {
                  id: 'patient.interactions.visit.1',
                  props: { key: 'patient.interactions.visit', name: 'Visit A', excludeFilter: false, constraints: [] },
                },
              },
              constraints: {},
            },
          },
        }

        const { dispatch, context } = buildToggleContext(state)

        queryModule.actions.toggleFilterContainerBooleanCondition(context as any, {
          filterContainerId: 'bfc-visit',
          operator: 'OR',
          parentId: 'bc-root',
        })

        expect(dispatch).toHaveBeenCalledWith('setBoolContainerState', expect.any(Object))

        const boolContainerModel = dispatch.mock.calls.find(([action]) => action === 'setBoolContainerState')![1]
        expect(boolContainerModel.props.boolfiltercontainers).toHaveLength(1)

        const mergedContainer = boolContainerModel.props.boolfiltercontainers[0]
        const mergedCardIds = mergedContainer.props.filterCards.map((fc: any) => fc.id)
        expect(mergedCardIds).toContain('patient')
        expect(mergedCardIds).toContain('patient.interactions.visit.1')
      })

      // State: Basic Data AND Visit AND NOT(Death) AND Measurement
      // This is the setup for the #1971 bug scenario
      function buildVisitDeathMeasurementState() {
        return {
          model: {
            result: 'bc-root',
            entities: {
              boolContainers: {
                'bc-root': {
                  id: 'bc-root',
                  props: {
                    type: 'boolcontainer',
                    boolfiltercontainers: ['bfc-basic', 'bfc-visit', 'bfc-death', 'bfc-measurement'],
                  },
                },
              },
              boolFilterContainers: {
                'bfc-basic': {
                  id: 'bfc-basic',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient'] },
                },
                'bfc-visit': {
                  id: 'bfc-visit',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient.interactions.visit.1'] },
                },
                'bfc-death': {
                  id: 'bfc-death',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient.interactions.death.1'] },
                },
                'bfc-measurement': {
                  id: 'bfc-measurement',
                  props: { type: 'boolfiltercontainer', op: 'OR', filterCards: ['patient.interactions.measurement.1'] },
                },
              },
              filterCards: {
                patient: {
                  id: 'patient',
                  props: { key: 'patient', name: 'Basic Data', excludeFilter: false, constraints: [] },
                },
                'patient.interactions.visit.1': {
                  id: 'patient.interactions.visit.1',
                  props: { key: 'patient.interactions.visit', name: 'Visit A', excludeFilter: false, constraints: [] },
                },
                'patient.interactions.death.1': {
                  id: 'patient.interactions.death.1',
                  props: { key: 'patient.interactions.death', name: 'Death A', excludeFilter: true, constraints: [] },
                },
                'patient.interactions.measurement.1': {
                  id: 'patient.interactions.measurement.1',
                  props: {
                    key: 'patient.interactions.measurement',
                    name: 'Measurement A',
                    excludeFilter: false,
                    constraints: [],
                  },
                },
              },
              constraints: {},
            },
          },
        }
      }

      it('visit + exclusion death + measurement produces 4 containers', () => {
        const state = buildVisitDeathMeasurementState()
        expect(Object.keys(state.model.entities.boolFilterContainers)).toHaveLength(4)
        expect(state.model.entities.filterCards['patient.interactions.death.1'].props.excludeFilter).toBe(true)
        expect(state.model.entities.filterCards['patient.interactions.visit.1'].props.excludeFilter).toBe(false)
        expect(state.model.entities.filterCards['patient.interactions.measurement.1'].props.excludeFilter).toBe(false)
      })

      // #1971: When toggling AND→OR on the measurement container (from inclusion view),
      // the merge should target the previous INCLUSION container (visit), not the
      // previous container by array index (death/exclusion).
      it('merges measurement with visit (not death) when toggling inclusion AND to OR (#1971)', () => {
        const state = buildVisitDeathMeasurementState()
        const { dispatch, context } = buildToggleContext(state)

        queryModule.actions.toggleFilterContainerBooleanCondition(context as any, {
          filterContainerId: 'bfc-measurement',
          operator: 'OR',
          parentId: 'bc-root',
        })

        const boolContainerModel = dispatch.mock.calls.find(([action]) => action === 'setBoolContainerState')![1]
        // Should have 3 containers: basic, visit+measurement merged, death
        expect(boolContainerModel.props.boolfiltercontainers).toHaveLength(3)

        // Visit container should now contain both visit AND measurement
        const visitContainer = boolContainerModel.props.boolfiltercontainers.find((c: any) =>
          c.props.filterCards.some((fc: any) => fc.id === 'patient.interactions.visit.1')
        )
        expect(visitContainer).toBeTruthy()
        const visitCardIds = visitContainer.props.filterCards.map((fc: any) => fc.id)
        expect(visitCardIds).toContain('patient.interactions.visit.1')
        expect(visitCardIds).toContain('patient.interactions.measurement.1')

        // Death container should remain untouched with only the death card
        const deathContainer = boolContainerModel.props.boolfiltercontainers.find((c: any) =>
          c.props.filterCards.some((fc: any) => fc.id === 'patient.interactions.death.1')
        )
        expect(deathContainer).toBeTruthy()
        const deathCardIds = deathContainer.props.filterCards.map((fc: any) => fc.id)
        expect(deathCardIds).toEqual(['patient.interactions.death.1'])
        expect(deathCardIds).not.toContain('patient.interactions.measurement.1')
      })
    })
  })

  describe('getters', () => {
    describe('getConstraint', () => {
      it('normalizes chart-formatted datetime strings so date controls can render after reload', () => {
        const state = {
          model: {
            entities: {
              constraints: {
                'patient.attributes.start_datetime': {
                  id: 'patient.attributes.start_datetime',
                  props: {
                    type: 'datetime',
                    fromDate: { value: '2025-09-30 14:30:00' },
                    toDate: { value: '2025-09-30 14:30:00' },
                  },
                },
              },
            },
          },
        }

        const constraint = queryModule.getters.getConstraint(state as any)('patient.attributes.start_datetime')

        expect(constraint.props.fromDate.value).toBeInstanceOf(Date)
        expect(constraint.props.toDate.value).toBeInstanceOf(Date)
      })

      it('keeps datetime constraints as Date objects when reloading ISO values', () => {
        const state = {
          model: {
            entities: {
              constraints: {
                'patient.attributes.start_datetime': {
                  id: 'patient.attributes.start_datetime',
                  props: {
                    type: 'datetime',
                    fromDate: { value: '2025-09-30T14:30:00.000Z' },
                    toDate: { value: '2025-09-30T18:45:00.000Z' },
                  },
                },
              },
            },
          },
        }

        const constraint = queryModule.getters.getConstraint(state as any)('patient.attributes.start_datetime')

        expect(constraint.props.fromDate.value).toBeInstanceOf(Date)
        expect(constraint.props.toDate.value).toBeInstanceOf(Date)
      })

      it('returns Date objects for time constraints after reload normalization', () => {
        const state = {
          model: {
            entities: {
              constraints: {
                'patient.attributes.admission_date': {
                  id: 'patient.attributes.admission_date',
                  props: {
                    type: 'time',
                    fromDate: { value: '2025-09-30T00:00:00.000Z' },
                    toDate: { value: '2025-09-30T23:59:59.999Z' },
                  },
                },
              },
            },
          },
        }

        const constraint = queryModule.getters.getConstraint(state as any)('patient.attributes.admission_date')

        expect(constraint.props.fromDate.value).toBeInstanceOf(Date)
        expect(constraint.props.toDate.value).toBeInstanceOf(Date)
      })

      it('preserves calendar day for YYYY-MM-DD time constraints', () => {
        const state = {
          model: {
            entities: {
              constraints: {
                'patient.attributes.admission_date': {
                  id: 'patient.attributes.admission_date',
                  props: {
                    type: 'time',
                    fromDate: { value: '1983-03-31' },
                    toDate: { value: '2026-04-17' },
                  },
                },
              },
            },
          },
        }

        const constraint = queryModule.getters.getConstraint(state as any)('patient.attributes.admission_date')

        const fromDate = constraint.props.fromDate.value as Date
        const toDate = constraint.props.toDate.value as Date
        expect(fromDate).toBeInstanceOf(Date)
        expect(toDate).toBeInstanceOf(Date)
        expect(fromDate.getFullYear()).toBe(1983)
        expect(fromDate.getMonth()).toBe(2)
        expect(fromDate.getDate()).toBe(31)
        expect(toDate.getFullYear()).toBe(2026)
        expect(toDate.getMonth()).toBe(3)
        expect(toDate.getDate()).toBe(17)
      })

      describe.each(['Asia/Singapore', 'UTC', 'America/New_York'])('time constraints in %s', timeZone => {
        const id = 'patient.attributes.admission_date'
        let previousTimeZone: string | undefined

        beforeEach(() => {
          previousTimeZone = process.env.TZ
          process.env.TZ = timeZone
        })

        afterEach(() => {
          if (previousTimeZone === undefined) delete process.env.TZ
          else process.env.TZ = previousTimeZone
        })

        const buildStore = () => {
          const state = {
            model: {
              entities: { constraints: { [id]: { id, props: { type: 'time', fromDate: {}, toDate: {} } } } },
            },
          }
          const getMriFrontendConfig = { getAttributeByPath: () => ({ getType: () => 'time' }) }
          const update = (payload: any) =>
            queryModule.actions.updateDateConstraintValue(
              {
                commit: (type: string, args: any) => (queryModule.mutations as any)[type](state, args),
                rootGetters: { getMriFrontendConfig },
              } as any,
              payload
            )
          const shown = () => {
            const { fromDate, toDate } = queryModule.getters.getConstraint(state as any)(id).props
            return { from: fromDate.value as Date, to: toDate.value as Date }
          }
          const sent = () => {
            const { fromDate, toDate } = JSON.parse(JSON.stringify(state.model.entities.constraints[id].props)) as any
            return [fromDate.value, toDate.value]
          }
          return { update, shown, sent, getMriFrontendConfig }
        }
        const sentRange = ['2012-01-01T00:00:00.000Z', '2012-12-31T23:59:59.999Z']

        it('shows the entered days and still sends them after the shown range is saved again', () => {
          const { update, shown, sent } = buildStore()
          update({
            constraintId: id,
            fromDateValue: new Date(2012, 0, 1),
            toDateValue: new Date(2012, 11, 31),
            isUTC: false,
          })

          expect(sent()).toEqual(sentRange)
          expect(DateUtils.displayDateFormat(shown().from)).toBe('2012-01-01')
          expect(DateUtils.displayDateFormat(shown().to)).toBe('2012-12-31')

          update({ constraintId: id, fromDateValue: shown().from, toDateValue: shown().to, isUTC: false })
          expect(sent()).toEqual(sentRange)
        })

        it('reads a stored timestamp without a zone as local', () => {
          const { update, shown } = buildStore()
          update({ constraintId: id, fromDateValue: '2012-01-01T00:00:00', toDateValue: '2012-12-31T00:00:00' })
          expect(DateUtils.displayDateFormat(shown().from)).toBe('2012-01-01')
          expect(DateUtils.displayDateFormat(shown().to)).toBe('2012-12-31')
        })

        it('filters on the days selected in the chart', async () => {
          const { update, shown, sent, getMriFrontendConfig } = buildStore()
          await queryModule.actions.drilldown(
            {
              rootGetters: { getMriFrontendConfig },
              getters: { getPlotlyElement: null },
              dispatch: (action: string, payload: any) => action === 'updateDateConstraintValue' && update(payload),
            } as any,
            {
              aSelectedData: [
                { id, value: '2012-01-01' },
                { id, value: '2012-12-31' },
              ],
            }
          )

          expect(sent()).toEqual(sentRange)
          expect(DateUtils.displayDateFormat(shown().to)).toBe('2012-12-31')
        })
      })
    })

    describe('getBookmarkFromIFR', () => {
      it('serializes manually-added time constraints (_absTime) with date expressions', () => {
        const constraintId = 'patient.interactions.condition.1._absTime'
        const state = {
          model: {
            result: 'bc-root',
            entities: {
              boolContainers: {
                'bc-root': {
                  props: {
                    boolfiltercontainers: ['bfc-1'],
                  },
                },
              },
              boolFilterContainers: {
                'bfc-1': {
                  props: {
                    filterCards: ['patient.interactions.condition.1'],
                  },
                },
              },
              filterCards: {
                'patient.interactions.condition.1': {
                  props: {
                    key: 'patient.interactions.condition',
                    name: 'Condition Occurrence',
                    index: 1,
                    instanceId: 'patient.interactions.condition.1',
                    inactive: false,
                    isEntry: false,
                    isExit: false,
                    excludeFilter: false,
                    layout: {
                      advancedTimeLayout: {
                        props: {
                          timeFilterModel: {
                            timeFilters: [],
                          },
                          timeFilterTitle: '',
                          showPreviousDefinition: false,
                        },
                      },
                    },
                    constraints: [constraintId],
                  },
                },
              },
              constraints: {
                [constraintId]: {
                  props: {
                    attrKey: '_absTime',
                    attributePath: 'patient.interactions.condition.attributes.startdate',
                    instanceId: constraintId,
                    type: 'time',
                    fromDate: { value: '2025-09-01' },
                    toDate: { value: '2025-09-30' },
                  },
                },
              },
            },
          },
        }

        const getters = {
          getBoolContainerRoot: () => state.model.result,
          getBoolContainer: (id: string) => state.model.entities.boolContainers[id],
          getBoolFilterContainer: (id: string) => state.model.entities.boolFilterContainers[id],
          getFilterCard: (id: string) => state.model.entities.filterCards[id],
          getFilterCardConstraints: (filterCardId: string) =>
            state.model.entities.filterCards[filterCardId].props.constraints.map(
              id => state.model.entities.constraints[id]
            ),
        }

        const rootGetters = {
          getHasAssignedConfig: true,
          getMriFrontendConfig: {
            getPaConfigId: () => 'cfg-id',
            getPaConfigVersion: () => 'A',
            getFilterCardByPath: () => ({
              getConfigPath: () => 'patient.interactions.condition',
            }),
          },
          getText: (key: string) => key,
        }

        const ifr = queryModule.getters.getIFR(state as any, getters as any, {} as any, rootGetters as any)
        const bookmark = queryModule.getters.getBookmarkFromIFR(state as any, { getIFR: ifr } as any)

        expect(JSON.stringify(bookmark)).toContain('2025-09-01')
        expect(JSON.stringify(bookmark)).toContain('2025-09-30')
      })
    })
  })
})
