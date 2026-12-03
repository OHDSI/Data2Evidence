import { describe, expect, it } from 'vitest'
import { buildCompareLayout, getCompareYAxisTitle, withEmptyCohorts } from '../cohortCompareBarData'

const MEASURE = 'patient.attributes.pcount'
const GENDER = 'patient.attributes.gender'

const response = (data: Record<string, unknown>[], categoryIds: string[] = ['cohortId']) => ({
  categories: categoryIds.map(id => ({ id })),
  measures: [{ id: MEASURE }],
  data,
  noDataReason: null,
})

describe('withEmptyCohorts', () => {
  it('adds a zero row for a cohort with no data', () => {
    const result = withEmptyCohorts(response([{ cohortId: 'a', [MEASURE]: 12 }]), ['a', 'b'])
    expect(result.data).toEqual([
      { cohortId: 'a', [MEASURE]: 12 },
      { cohortId: 'b', [MEASURE]: 0 },
    ])
  })

  it('adds a zero row for every cohort when no cohort has data', () => {
    const result = withEmptyCohorts(response([]), ['a', 'b'])
    expect(result.data).toEqual([
      { cohortId: 'a', [MEASURE]: 0 },
      { cohortId: 'b', [MEASURE]: 0 },
    ])
  })

  it('sets the other x-axis attributes of a zero row to NoValue', () => {
    const result = withEmptyCohorts(
      response([{ cohortId: 'a', [GENDER]: 'FEMALE', [MEASURE]: 7 }], ['cohortId', GENDER]),
      ['a', 'b']
    )
    expect(result.data[1]).toEqual({ cohortId: 'b', [GENDER]: 'NoValue', [MEASURE]: 0 })
  })

  it('returns the same response when every cohort has data', () => {
    const original = response([
      { cohortId: 'a', [MEASURE]: 1 },
      { cohortId: 'b', [MEASURE]: 2 },
    ])
    expect(withEmptyCohorts(original, ['a', 'b'])).toBe(original)
  })

  it('does not change the original response', () => {
    const original = response([{ cohortId: 'a', [MEASURE]: 1 }])
    withEmptyCohorts(original, ['a', 'b'])
    expect(original.data).toEqual([{ cohortId: 'a', [MEASURE]: 1 }])
  })

  it('returns the response unchanged when it has no measure', () => {
    const original = { ...response([]), measures: [] }
    expect(withEmptyCohorts(original, ['a'])).toBe(original)
  })
})

describe('buildCompareLayout', () => {
  const base = { barmode: 'stack', xaxis: { automargin: true }, yaxis: { automargin: true } }

  it('sets the x axis type and the y axis title', () => {
    const layout = buildCompareLayout(base, 'multicategory', 'Basic Data - Patient Count')
    expect(layout.xaxis).toEqual({ automargin: true, type: 'multicategory' })
    expect(layout.yaxis).toEqual({ automargin: true, title: { text: 'Basic Data - Patient Count' } })
    expect(layout.barmode).toBe('stack')
  })

  it('does not change the shared layout', () => {
    buildCompareLayout(base, 'category', 'Patient Count')
    expect(base).toEqual({ barmode: 'stack', xaxis: { automargin: true }, yaxis: { automargin: true } })
  })
})

describe('getCompareYAxisTitle', () => {
  const measure = { id: MEASURE, name: 'Patient Count' }

  it('uses the name from the config', () => {
    expect(getCompareYAxisTitle(measure, () => 'Basic Data - Patient Count')).toBe('Basic Data - Patient Count')
  })

  it('falls back to the measure name from the response', () => {
    expect(getCompareYAxisTitle(measure, () => undefined)).toBe('Patient Count')
  })

  it('is empty when the response has no measure', () => {
    expect(getCompareYAxisTitle(undefined, () => 'x')).toBe('')
  })
})
