<template>
  <DataSourcePicker
    :current-key="currentKey"
    :sources="opts.sources.value"
    :loading="opts.loading.value"
    @select="onSelect"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import DataSourcePicker from './DataSourcePicker.vue'
import { useDataSourceOptions } from '../composables/useDataSourceOptions'
import type { DataSourceCardVM } from '../composables/useDataSourceCatalog'
import { isDataQualityItem, parseAtlasReportType } from '../utils/routes'

const props = defineProps<{
  currentKey: string | null
  token: string | null
  onSelect: (source: DataSourceCardVM) => void
  onUnavailable?: (source: DataSourceCardVM) => void
  onFallback?: () => void
}>()

const opts = useDataSourceOptions(() => props.token)

const current = computed(() => opts.sources.value.find(s => s.id === props.currentKey) ?? null)
// Atlas3 moves between reports of one source without remounting us, so follow the hash.
const hash = ref(window.location.hash)
const syncHash = (): void => { hash.value = window.location.hash }
window.addEventListener('hashchange', syncHash)
onBeforeUnmount(() => window.removeEventListener('hashchange', syncHash))

// Atlas3's report route can't show this source's report: no reports, or data quality without a WebAPI source.
const isUnavailable = (source: DataSourceCardVM, currentHash: string): boolean => {
  const report = parseAtlasReportType(currentHash)
  return !source.canViewReports || (!!report && isDataQualityItem(report) && !source.hasWebApiSource)
}

watch([current, hash], ([source, currentHash]) => {
  if (source && isUnavailable(source, currentHash)) props.onUnavailable?.(source)
}, { immediate: true })

watch([opts.loading, current], ([loading, source]) => {
  if (!loading && !source) props.onFallback?.()
}, { immediate: true })
</script>
