export const COHORT_ID = 'cohortId'
export const NO_VALUE = 'NoValue'

export interface CompareBarResponse {
  categories: { id: string }[]
  measures: { id: string }[]
  data: Record<string, unknown>[]
}

export function withEmptyCohorts<T extends CompareBarResponse>(response: T, cohortIds: string[]): T {
  const measureId = response.measures[0]?.id
  if (!measureId) return response

  const presentIds = new Set(response.data.map(row => row[COHORT_ID]))
  const missingIds = cohortIds.filter(id => !presentIds.has(id))
  if (missingIds.length === 0) return response

  const otherCategoryIds = response.categories.map(category => category.id).filter(id => id !== COHORT_ID)
  const emptyRows = missingIds.map(cohortId => ({
    [COHORT_ID]: cohortId,
    ...Object.fromEntries(otherCategoryIds.map(id => [id, NO_VALUE])),
    [measureId]: 0,
  }))

  return { ...response, data: [...response.data, ...emptyRows] }
}

interface AxisLayout {
  xaxis?: Record<string, unknown>
  yaxis?: Record<string, unknown>
}

export function buildCompareLayout<T extends AxisLayout>(base: T, axisType: string, yAxisTitle: string): T {
  const layout: T = JSON.parse(JSON.stringify(base))
  return {
    ...layout,
    xaxis: { ...layout.xaxis, type: axisType },
    yaxis: { ...layout.yaxis, title: { text: yAxisTitle } },
  }
}

export function getCompareYAxisTitle(
  measure: { id: string; name?: string } | undefined,
  resolveName: (attributeId: string) => string | undefined
): string {
  if (!measure) return ''
  return resolveName(measure.id) || measure.name || ''
}
