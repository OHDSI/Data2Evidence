<script setup lang="ts">
/**
 * The dialog that shows the dashboard flow's progress, errors and the
 * dashboard. Behaviour and markup are pinned by
 * src/__parity__/dashboardModal.scenarios.ts.
 */
import { computed, nextTick, ref, watch } from "vue";
import type { WizardDashboardState } from "../services/wizardDashboardState";
import ShinyDashboardIframe from "./ShinyDashboardIframe.vue";
import styles from "./WizardDashboardModal.module.css";

const props = defineProps<{
  state: WizardDashboardState;
  datasetId?: string;
  getToken?: () => Promise<string>;
}>();

const emit = defineEmits<{ close: []; retry: [] }>();

const stageMessages: Partial<Record<WizardDashboardState["status"], string>> = {
  "applying-filters": "Applying filters...",
  materializing: "Creating the cohort…",
  "opening-dashboard": "Opening the dashboard…",
};

const closeButtonRef = ref<HTMLButtonElement | null>(null);
const isWorking = computed(() => props.state.status !== "error" && props.state.status !== "ready");
const modalClass = computed(
  () =>
    `${styles.modal} ${isWorking.value ? styles.modalWorking : props.state.status === "ready" ? styles.modalReady : ""}`,
);
const workingMessage = computed(() => stageMessages[props.state.status] ?? "Preparing the dashboard…");

function handleKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape" && !isWorking.value) emit("close");
}

// While open: Escape closes once not working, Close gets focus, and focus
// goes back where it was on close. This re-runs when isWorking changes,
// which moves focus to Close once the run has finished.
watch(
  [() => props.state.isOpen, isWorking],
  ([isOpen], _old, onCleanup) => {
    if (!isOpen) return;
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void nextTick(() => closeButtonRef.value?.focus());
    window.addEventListener("keydown", handleKeyDown);
    onCleanup(() => {
      window.removeEventListener("keydown", handleKeyDown);
      returnFocus?.focus();
    });
  },
  { immediate: true },
);
</script>

<template>
  <div v-if="state.isOpen" :class="styles.backdrop" role="presentation">
    <section
      :class="modalClass"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wizard-dashboard-title"
      :aria-busy="String(isWorking)"
    >
      <div v-if="!isWorking" :class="styles.header">
        <h2 id="wizard-dashboard-title">Wizard dashboard</h2>
        <!-- Kept on one line: Prettier would wrap the × in spaces, changing the markup. -->
        <!-- prettier-ignore -->
        <button ref="closeButtonRef" type="button" :class="styles.closeButton" aria-label="Close dashboard" @click="emit('close')">×</button>
      </div>
      <div :class="styles.content" aria-live="polite">
        <div v-if="isWorking" :class="styles.workingStatus">
          <h2 id="wizard-dashboard-title" :class="styles.workingTitle">Generating dashboard</h2>
          <span :class="styles.spinner" aria-hidden="true" />
          <p :class="styles.workingMessage">{{ workingMessage }}</p>
        </div>
        <div v-if="state.status === 'error'" :class="styles.status">
          <p :class="styles.error">{{ state.error }}</p>
          <button type="button" :class="styles.actionButton" @click="emit('retry')">Try again</button>
        </div>
        <div v-if="state.status === 'ready'" :class="styles.dashboard">
          <ShinyDashboardIframe
            v-if="datasetId && state.result"
            :dataset-id="datasetId"
            :cohort-id="state.result.cohortId"
            :wizard-config="state.result.wizardConfig"
            :mriquery="state.result.mriquery"
            :get-token="getToken"
          />
          <p v-else :class="styles.error">The dashboard context is incomplete.</p>
        </div>
      </div>
    </section>
  </div>
</template>
