import { describe, expect, it } from 'vitest'
import { ChartNoDataState, getChartNoDataState } from '../chartNoDataState'

const NO_MATCHING = 'No matching patients'

describe('getChartNoDataState', () => {
  it('has no state when the chart has data', () => {
    expect(getChartNoDataState({ data: [{ a: 1 }], totalPatientCount: 20 }, NO_MATCHING)).toBe(ChartNoDataState.NONE)
  })

  it('reports a result set that is too large', () => {
    const chartData = {
      data: [],
      totalPatientCount: 0,
      messageKey: 'MRI_PA_SERVICES_ERROR_TOO_MANY_RESULTS',
      noDataReason: "Can't display result. Result set is too large.",
    }

    expect(getChartNoDataState(chartData, NO_MATCHING)).toBe(ChartNoDataState.TOO_LARGE)
  })

  it('has no state when no patients match, so the minimum cohort placeholder can show', () => {
    expect(getChartNoDataState({ data: [], noDataReason: NO_MATCHING }, NO_MATCHING)).toBe(ChartNoDataState.NONE)
  })

  it('reports an error for other reasons', () => {
    expect(getChartNoDataState({ data: [], noDataReason: 'Select an x axis' }, NO_MATCHING)).toBe(
      ChartNoDataState.ERROR
    )
    expect(getChartNoDataState({ data: [], noDataReason: undefined }, NO_MATCHING)).toBe(ChartNoDataState.ERROR)
  })

  it('accepts a missing chart data value', () => {
    expect(getChartNoDataState(undefined, NO_MATCHING)).toBe(ChartNoDataState.NONE)
  })
})
