<script setup lang="ts">
/**
 * The Shiny dashboard inside the wizard dashboard modal. Behaviour and markup
 * are pinned by src/__parity__/dashboardModal.scenarios.ts.
 *
 * The dashboard says SHINYLIVE_READY; we answer with the token and context
 * by postMessage, only to the dashboard's own window and origin.
 */
import { computed, onBeforeUnmount, ref, watch, watchEffect } from "vue";
import {
  buildShinyDashboardAuthMessage,
  buildShinyDashboardIframeUrl,
  resolveShinyDashboardMessageSource,
} from "../utils/shinyDashboardContext";
import styles from "./ShinyDashboardIframe.module.css";

const props = defineProps<{
  datasetId: string;
  cohortId: number;
  wizardConfig: Record<string, unknown>;
  mriquery: string;
  getToken?: () => Promise<string>;
}>();

/** Without a ready message, stop showing Loading this long after the page loads. */
const READY_FALLBACK_MS = 5000;

const iframeRef = ref<HTMLIFrameElement | null>(null);
const token = ref("");
const isReady = ref(false);
const error = ref<string | null>(null);
const reloadKey = ref(0);
let fallbackTimer: number | null = null;
let messageTarget: Window | null = null;

const iframeUrl = computed(() => buildShinyDashboardIframeUrl(props.datasetId, props.wizardConfig));
const iframeOrigin = computed(() => {
  try {
    return new URL(iframeUrl.value, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
});

function clearFallbackTimer() {
  if (fallbackTimer !== null) {
    window.clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

function sendContext(targetWindow?: Window | null) {
  const iframeWindow = targetWindow ?? messageTarget ?? iframeRef.value?.contentWindow;
  if (!iframeWindow || !token.value) return;
  iframeWindow.postMessage(
    buildShinyDashboardAuthMessage({
      token: token.value,
      datasetId: props.datasetId,
      cohortId: String(props.cohortId),
      wizardConfig: props.wizardConfig,
      mriquery: props.mriquery,
    }),
    iframeOrigin.value,
  );
}

// Fetch the token on mount, when getToken changes, and on Retry.
watch(
  [() => props.getToken, reloadKey],
  ([getToken], _old, onCleanup) => {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    token.value = "";
    if (!getToken) {
      error.value = "Authentication is unavailable for this dashboard.";
      return;
    }
    getToken()
      .then((nextToken) => {
        if (!active) return;
        if (nextToken) token.value = nextToken;
        else error.value = "Authentication is unavailable for this dashboard.";
      })
      .catch(() => {
        if (active) error.value = "Authentication failed. Please try opening the dashboard again.";
      });
  },
  { immediate: true },
);

function handleMessage(event: MessageEvent) {
  const sourceWindow = resolveShinyDashboardMessageSource(event.source, iframeRef.value?.contentWindow);
  if (!sourceWindow || event.origin !== iframeOrigin.value) return;
  if (event.data?.type === "SHINYLIVE_READY") {
    messageTarget = sourceWindow;
    clearFallbackTimer();
    isReady.value = true;
    sendContext(sourceWindow);
  } else if (event.data?.type === "SHINYLIVE_ERROR") {
    error.value = "The dashboard reported an error. Please try opening it again.";
  }
}
window.addEventListener("message", handleMessage);

// Send again whenever the token or the context changes while ready.
watchEffect(() => {
  if (isReady.value && token.value) sendContext();
});

// A new page means a new window to answer.
watch([iframeUrl, reloadKey], () => {
  messageTarget = null;
});

onBeforeUnmount(() => {
  window.removeEventListener("message", handleMessage);
  clearFallbackTimer();
});

function handleLoad() {
  clearFallbackTimer();
  fallbackTimer = window.setTimeout(() => {
    isReady.value = true;
  }, READY_FALLBACK_MS);
}

function retryDashboard() {
  clearFallbackTimer();
  error.value = null;
  isReady.value = false;
  messageTarget = null;
  reloadKey.value += 1;
}
</script>

<template>
  <p v-if="!iframeUrl" :class="styles.error">This Wizard does not specify a dashboard type.</p>
  <div v-else :class="styles.wrapper">
    <div v-if="!isReady && !error" :class="styles.overlay" aria-live="polite">
      <span :class="styles.spinner" aria-hidden="true" />
      <p>Loading dashboard…</p>
    </div>
    <div v-if="error" :class="styles.overlay" role="alert">
      <p :class="styles.error">{{ error }}</p>
      <button type="button" :class="styles.retryButton" @click="retryDashboard">Retry dashboard</button>
    </div>
    <iframe
      :key="`${iframeUrl}-${reloadKey}`"
      ref="iframeRef"
      :src="iframeUrl"
      title="Wizard analysis dashboard"
      :class="styles.iframe"
      @load="handleLoad"
    />
  </div>
</template>
