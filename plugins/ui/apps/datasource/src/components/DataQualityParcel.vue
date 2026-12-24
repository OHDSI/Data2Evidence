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
// Serialises updates and unmount, so none lands while the parcel is mid-mount or mid-update.
let queue: Promise<unknown> = Promise.resolve()

const parcelProps = (el: HTMLElement) => dataQualityParcelProps({ sourceKey: props.sourceKey, itemId: props.itemId, getToken }, el)

onMounted(async () => {
  try {
    if (!pluginProps.mountParcel || !host.value) throw new Error('mountParcel is not available')
    const base = pluginBaseUrl(DATA_QUALITY_PLUGIN, pluginProps.uiFilesUrl)
    await injectPluginStyle(DATA_QUALITY_PLUGIN, `${base}style.css`)
    if (disposed) return
    const handle = pluginProps.mountParcel(loadPlugin(base), parcelProps(host.value))
    parcel = handle
    await handle.mountPromise
    if (disposed) return
    status.value = 'mounted'
    // Props may have changed while it was mounting.
    sendUpdate()
  } catch (e) {
    console.error('[datasource] Could not mount data quality', e)
    if (!disposed) status.value = 'error'
  }
})

// Dashboard ↔ checks and source switches go through update(), as in Atlas3.
function sendUpdate(): void {
  queue = queue.then(() => {
    const handle = parcel
    if (disposed || !handle || !host.value || handle.getStatus() !== 'MOUNTED') return
    return handle.update?.(parcelProps(host.value))
  }).catch(e => console.error('[datasource] Could not update data quality', e))
}

watch(() => [props.sourceKey, props.itemId], sendUpdate)

onBeforeUnmount(() => {
  disposed = true
  const handle = parcel
  parcel = null
  if (!handle) return
  // Wait for a mount still in flight, so it can't outlive this component.
  queue = queue
    .then(() => handle.mountPromise)
    .then(() => (handle.getStatus() === 'MOUNTED' ? handle.unmount() : undefined))
    .catch(() => {})
})
</script>

<style scoped>
.ds-dq-parcel__error {
  color: rgb(var(--v-theme-error));
  font-size: 14px;
}
</style>
