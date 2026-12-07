<template>
  <div class="stackbar-container" id="columnbar-chart" style="width: 100%; height: 100%">
    <chartErrorMessage :errorMessage="errorMessage"></chartErrorMessage>
  </div>
</template>

<script lang="ts">
import { mapActions, mapGetters } from 'vuex'
import axios from 'axios'
import Plotly from '../lib/CustomPlotly'
import chartErrorMessage from './ChartErrorMessage.vue'
import Constants from '../utils/Constants'
import { buildCompareLayout, getCompareYAxisTitle, withEmptyCohorts } from './helpers/cohortCompareBarData'

export default {
  name: 'StackBarCohortCompare',
  props: ['busyEv', 'bookmarkList', 'xAxes', 'yAxis', 'sortOrder', 'setUpperAxisEv', 'setLowerAxisEv'],
  data() {
    return {
      errorMessage: '',
      sbChartStyle: {},
      debounceId: 0,
      bookmarks: this.bookmarkList,
      chartData: {},
      selectedAxis: {
        x: {},
        y: {},
      },
      barCompareChart: null,
      requestId: 0,
      requestCancel: null as (() => void) | null,
      isUnmounted: false,
    }
  },
  mounted() {
    this.setUpSelectedAxis()
    this.layout = buildCompareLayout(Constants.PlotlyConsts.layout, 'category', '')
    this.config = Constants.PlotlyConsts.config
    if (this.barCompareChart) {
      Plotly.purge(this.barCompareChart)
    }
    this.fireCompareRequest()
  },
  beforeUnmount() {
    this.isUnmounted = true
    this.cancelRequest()
    this.$emit('busyEv', false)
    if (this.barCompareChart) {
      Plotly.purge(this.barCompareChart)
      this.barCompareChart = null
    }
  },
  watch: {
    yAxis() {
      this.fireCompareRequest()
    },
    xAxes() {
      this.fireCompareRequest()
    },
    sortOrder() {
      this.renderChart()
    },
  },
  computed: {
    ...mapGetters(['dataToTraces', 'getMriFrontendConfig', 'getText', 'processResponse', 'getSelectedDataset']),
  },
  methods: {
    ...mapActions(['ajaxAuth']),
    setUpSelectedAxis() {
      const config = this.getMriFrontendConfig
      const axes = [
        { name: 'x', val: this.xAxes },
        { name: 'y', val: this.yAxis },
      ]
      axes.forEach(axis => {
        if (axis.val) {
          const filterCardName = config.getFilterCardByPath(config.getAttributeByPath(axis.val).sParentPath)
            .oInternalConfigFilterCard.name
            ? config.getFilterCardByPath(config.getAttributeByPath(axis.val).sParentPath).oInternalConfigFilterCard.name
            : this.getText('MRI_PA_FILTERCARD_TITLE_BASIC_DATA')
          const attributeName = config.getAttributeByPath(axis.val).oInternalConfigAttribute.name
          this.selectedAxis[axis.name].axisPropertyText = filterCardName
          this.selectedAxis[axis.name].axisAttrText = attributeName
          this.selectedAxis[axis.name].axisPropertyTooltip = filterCardName + ' - ' + attributeName
        } else {
          this.selectedAxis[axis.name].axisPropertyText = this.getText('MRI_PA_CHART_AXIS_PLACEHOLDER')
          this.selectedAxis[axis.name].axisAttrText = ''
          this.selectedAxis[axis.name].axisPropertyTooltip = ''
        }
      })
      this.getUpperAxisProperties()
      this.getLowerAxisProperties()
    },
    fireCompareRequest() {
      const configMetadata = this.getMriFrontendConfig.getConfigMetadata()
      this.requestId += 1
      const requestId = this.requestId

      if (this.requestCancel) {
        this.requestCancel()
        this.requestCancel = null
      }

      const cancelToken = new axios.CancelToken(c => {
        this.requestCancel = () => c('cancel')
      })

      this.$emit('busyEv', true)
      this.$emit('response', null)

      this.ajaxAuth({
        method: 'get',
        url:
          '/analytics-svc/api/services/patient/cohorts/compare/barchart?' +
          'ids=' +
          this.bookmarks.map(e => e.id).join(',') +
          '&xaxis=' +
          this.xAxes +
          '&yaxis=' +
          this.yAxis +
          '&configId=' +
          configMetadata.configId +
          '&configVersion=' +
          configMetadata.configVersion +
          '&datasetId=' +
          this.getSelectedDataset.id,
        cancelToken,
      })
        .then(({ data }) => {
          if (this.isUnmounted || requestId !== this.requestId) return
          const compareData = withEmptyCohorts(
            data,
            this.bookmarks.map(e => e.id)
          )
          this.chartData = this.processResponse(compareData)
          this.setupPlotly()
          this.renderChart()
          this.requestCancel = null
          // The PNG export reads this. Without it ImageExport falls back to the
          // main chart's store response, which is `{}` when Compare is opened
          // from the Data Exploration list, so the export gate sees no data and
          // returns silently. KMCohortCompare already emits; this one did not.
          this.$emit('response', compareData)
          this.$emit('busyEv', false)
        })
        .catch(({ response }) => {
          if (this.isUnmounted || requestId !== this.requestId) return
          if (this.barCompareChart) {
            Plotly.purge(this.barCompareChart)
            this.barCompareChart = null
          }
          let noDataReason = this.getText('MRI_PA_CHART_NO_DATA_DEFAULT_MESSAGE')

          if (response) {
            // For all handled errors from backend
            if (response.status === 500) {
              noDataReason = response.data.errorMessage
              if (response.data.errorType === 'MRILoggedError') {
                noDataReason = this.getText('MRI_DB_LOGGED_MESSAGE', response.data.logId)
              }
            }
          }

          this.errorMessage = noDataReason
          this.requestCancel = null
          // Clear it, so a failed refetch cannot leave the previous chart's data
          // behind and let the export run against a chart that is not there.
          this.$emit('response', null)
          this.$emit('busyEv', false)
        })
    },
    getAttributeDisplayName(attributeId: string) {
      const config = this.getMriFrontendConfig
      const attribute = config.getAttributeByPath(attributeId)
      if (!attribute) return undefined
      const filterCardName =
        attribute.sParentPath === 'patient'
          ? this.getText('MRI_PA_FILTERCARD_TITLE_BASIC_DATA')
          : config.getFilterCardByPath(attribute.sParentPath)?.getName()
      if (!filterCardName) return undefined
      return `${filterCardName} - ${attribute.getName()}`
    },
    cancelRequest() {
      if (this.requestCancel) {
        this.requestCancel()
        this.requestCancel = null
      }
    },
    setupPlotly() {
      this.barCompareChart = this.$el
      Plotly.newPlot(this.barCompareChart, this.chartData.traces, this.layout, this.config)
    },
    renderChart() {
      const data = JSON.parse(JSON.stringify(this.chartData))
      data.categories.forEach(category => {
        if (category.id && category.id !== 'cohortId') {
          const sParent = this.getMriFrontendConfig.getAttributeByPath(category.id).sParentPath
          let filterCardName = ''
          if (sParent === 'patient') {
            filterCardName = this.getText('MRI_PA_FILTERCARD_TITLE_BASIC_DATA')
          } else {
            filterCardName = this.getMriFrontendConfig.getFilterCardByPath(sParent).getName()
          }
          const attributeName = this.getMriFrontendConfig.getAttributeByPath(category.id).getName()
          // prevent duplicate prefixes
          if (!category.name || !category.name.startsWith(filterCardName + ' - ')) {
            category.name = `${filterCardName} - ${attributeName}`
          }
        } else {
          category.name = this.getText('MRI_PA_VIEW_COHORT_TITLE')
          category.id = 'cohortName' // Use saved name for bar label
        }
      })

      // add name of bookmark id to bookmark name in data
      data.data.forEach(d => {
        this.bookmarks.forEach(bookmark => {
          if (bookmark.id === d.cohortId) {
            d.cohortName = bookmark.name
          }
        })
      })

      this.chartData = this.dataToTraces(data)
      this.layout = buildCompareLayout(
        Constants.PlotlyConsts.layout,
        this.chartData.axisType,
        getCompareYAxisTitle(this.chartData.measures?.[0], this.getAttributeDisplayName)
      )
      Plotly.react(this.barCompareChart, this.chartData.traces, this.layout, this.config)
    },
    getLowerAxisProperties() {
      //     this.setUpSelectedAxis();
      const xAxisProperties = [
        {
          chart: 'bar',
          type: 'x',
          order: 0,
          layoutLeft: 0,
          layoutTop: 0,
          layoutBottom: 60,
          icon: '',
          iconFamily: 'app-MRI-icons',
          active: true,
          isCategory: true,
          isMeasure: false,
          axisPropertyTooltip: this.selectedAxis.x.axisPropertyTooltip,
          axisPropertyText: this.selectedAxis.x.axisPropertyText,
          axisAttrText: this.selectedAxis.x.axisAttrText,
        },
      ]
      this.$emit('setLowerAxisEv', xAxisProperties)
      return xAxisProperties
    },
    getUpperAxisProperties() {
      //  this.setUpSelectedAxis();
      const upperAxisProperties = [
        {
          chart: 'bar',
          type: 'y',
          order: 0,
          icon: '',
          iconFamily: 'app-MRI-icons',
          isCategory: false,
          isMeasure: true,
          active: true,
          layoutLeft: 0,
          layoutTop: 185,
          layoutBottom: 0,
          axisPropertyTooltip: this.selectedAxis.y.axisPropertyTooltip,
          axisPropertyText: this.selectedAxis.y.axisPropertyText,
          axisAttrText: this.selectedAxis.y.axisAttrText,
        },
      ]
      this.$emit('setUpperAxisEv', upperAxisProperties)
      return upperAxisProperties
    },
  },
  components: {
    chartErrorMessage,
  },
}
</script>
