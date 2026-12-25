export enum ChartNoDataState {
  NONE = 'none',
  TOO_LARGE = 'tooLarge',
  ERROR = 'error',
}

const TOO_MANY_RESULTS_KEY = 'MRI_PA_SERVICES_ERROR_TOO_MANY_RESULTS'

export const getChartNoDataState = (chartData: any, noMatchingPatientsReason: string): ChartNoDataState => {
  if (!chartData || !Object.prototype.hasOwnProperty.call(chartData, 'noDataReason')) {
    return ChartNoDataState.NONE
  }
  if (chartData.messageKey === TOO_MANY_RESULTS_KEY) {
    return ChartNoDataState.TOO_LARGE
  }
  if (chartData.noDataReason === noMatchingPatientsReason) {
    return ChartNoDataState.NONE
  }
  return ChartNoDataState.ERROR
}
