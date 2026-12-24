<template>
  <div class="ds-dq-parcel">
    <AtlasSkeleton
      v-if="status === 'loading'"
      type="card"
    />
    <p
      v-else-if="status === 'error'"
      class="ds-dq-parcel__error"
      data-testid="d2e-datasource-dq-error"
    >
      Data quality could not be loaded. Reload the page to try again.
    </p>
    <div
      ref="host"
      data-testid="d2e-datasource-dq-parcel"
    />
  </div>
</template>

<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AtlasSkeleton } from '@ohdsi/atlas-ui'
import {
  DATA_QUALITY_PLUGIN, dataQualityParcelProps, injectPluginStyle, loadPlugin, pluginBaseUrl,
  type MountParcel, type ParcelHandle,
} from '../utils/pluginParcel'

const props = defineProps<{ sourceKey: string; itemId: string }>()

const pluginProps = inject<{ mountParcel?: MountParcel; uiFilesUrl?: string; getToken?: () => Promise<string>; authContext?: { token?: string | null } }>('pluginProps', {})
const getToken = pluginProps.getToken ?? (async () => pluginProps.authContext?.token ?? '')

const host = ref<HTMLElement | null>(null)
const status = ref<'loading' | 'mounted' | 'error'>('loading')
let parcel: ParcelHandle | null = null
let disposed = false

const parcelProps = (el: HTMLElement) => dataQualityParcelProps({ sourceKey: props.sourceKey, itemId: props.itemId, getToken }, el)

onMounted(async () => {
  try {
    if (!pluginProps.mountParcel || !host.value) throw new Error('mountParcel is not available')
    const base = pluginBaseUrl(DATA_QUALITY_PLUGIN, pluginProps.uiFilesUrl)
    await injectPluginStyle(DATA_QUALITY_PLUGIN, `${base}style.css`)
    if (disposed) return
    parcel = pluginProps.mountParcel(loadPlugin(base), parcelProps(host.value))
    await parcel.mountPromise
    status.value = 'mounted'
    if (disposed) await unmountParcel()
  } catch (e) {
    console.error('[datasource] Could not mount data quality', e)
    status.value = 'error'
  }
})

// Dashboard ↔ checks and source switches go through update(), as in Atlas3.
watch(() => [props.sourceKey, props.itemId], () => {
  if (parcel?.getStatus() === 'MOUNTED' && host.value) void parcel.update?.(parcelProps(host.value))
})

async function unmountParcel(): Promise<void> {
  const current = parcel
  parcel = null
  if (current?.getStatus() === 'MOUNTED') await current.unmount().catch(() => {})
}

onBeforeUnmount(() => {
  disposed = true
  void unmountParcel()
})
</script>

<style scoped>
.ds-dq-parcel__error {
  color: rgb(var(--v-theme-error));
  font-size: 14px;
}
</style>
