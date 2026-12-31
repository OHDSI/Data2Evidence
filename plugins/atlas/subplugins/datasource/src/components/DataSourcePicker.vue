<template>
  <D2eDataSourceSelect
    :model-value="loading ? null : currentKey"
    :items="items"
    :loading="loading"
    :disabled="loading"
    label="Data Sources"
    hide-details
    data-testid="d2e-datasource-picker"
    @update:model-value="onPick"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { D2eDataSourceSelect } from '@d2e/ui'
import type { DataSourceCardVM } from '../composables/useDataSourceCatalog'

const props = defineProps<{
  currentKey: string | null
  sources: DataSourceCardVM[]
  loading?: boolean
}>()

const emit = defineEmits<{ select: [source: DataSourceCardVM] }>()

const items = computed(() => props.sources.map(s => ({ label: s.name, value: s.id })))

function onPick(id: string | null): void {
  const source = props.sources.find(s => s.id === id)
  if (source && source.id !== props.currentKey) emit('select', source)
}
</script>
