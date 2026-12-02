<script setup lang="ts">
import { computed, onErrorCaptured, ref, watch, type Component } from "vue";
import type { StepType } from "../types/wizard";
import StepSelection from "./StepSelection.vue";
import StepIntro from "./StepIntro.vue";
import StepForm from "./StepForm.vue";
import StepResults from "./StepResults.vue";
import { useWizardStore } from "../stores/wizard";
import { storeToRefs } from "pinia";
import { usePortalPropsStore } from "../stores/portalProps";

const { props: portalProps } = storeToRefs(usePortalPropsStore());

const shellRef = ref<HTMLElement | null>(null);

const stepTypeRegistry: Record<StepType, Component> = {
  selection: StepSelection,
  intro: StepIntro,
  form: StepForm,
  results: StepResults,
};

const wizardStore = useWizardStore();
const { currentStepIndex, selectedWizard, currentStepConfig } = storeToRefs(wizardStore);
const { setCurrentStepIndex, resetWizard } = wizardStore;
const caughtError = ref<Error | null>(null);
const isDev = import.meta.env.DEV;

onErrorCaptured((err, _instance, info) => {
  console.error("[Wizards] Error caught by ErrorBoundary:", err, info);
  caughtError.value = err instanceof Error ? err : new Error(String(err));
  return false;
});

const view = computed(() => {
  if (currentStepIndex.value === -1) {
    return { kind: "step" as const, component: StepSelection };
  }

  if (currentStepIndex.value > -1 && !selectedWizard.value) {
    return { kind: "step" as const, component: StepSelection };
  }

  const stepConfig = currentStepConfig.value;
  if (!stepConfig || !selectedWizard.value) {
    return {
      kind: "error" as const,
      message: "Unable to load step configuration. Please return to the selection page.",
    };
  }

  const component = stepTypeRegistry[stepConfig.type];
  if (!component) {
    return { kind: "error" as const, message: `Unknown step type: ${stepConfig.type}` };
  }

  return { kind: "step" as const, component };
});

const isAtlas = computed(() => portalProps.value.isAtlas === true);

watch(
  view,
  (current) => {
    if (current.kind === "error") {
      console.error("[Wizards] Invalid step configuration: ", {
        stepConfig: currentStepConfig.value,
        selectedWizard: selectedWizard.value?.id,
        currentStepIndex: currentStepIndex.value,
      });
    }
  },
  { immediate: true },
);

// Inside Atlas, fit the shell between its top and the card's visible bottom,
// so only the wizard scrolls (WizardShell.tsx lines 30–62).
// shellRef is a source on purpose: it is null until mount, and its change to the
// <div> triggers the first run once the element exists to be measured.
watch(
  [shellRef, isAtlas, currentStepIndex],
  ([shell, atlas, index], _old, onCleanup) => {
    if (!shell || !atlas || index === -1) {
      return;
    }

    // .page-wrapper and .page-card are owned by Atlas and supply the outer spacing.
    const pageWrapper = shell.closest<HTMLElement>(".page-wrapper");
    const pageCard = shell.closest<HTMLElement>(".page-card");

    const fitShellToViewport = () => {
      const shellTop = shell.getBoundingClientRect().top;
      const viewportBottom = Math.min(
        pageWrapper?.getBoundingClientRect().bottom ?? window.innerHeight,
        window.innerHeight,
      );
      const wrapperBottomPadding = Number.parseFloat(
        pageWrapper ? window.getComputedStyle(pageWrapper).paddingBottom : "0",
      );
      const cardBottomPadding = Number.parseFloat(pageCard ? window.getComputedStyle(pageCard).paddingBottom : "0");
      const availableHeight = Math.max(320, viewportBottom - shellTop - wrapperBottomPadding - cardBottomPadding);
      shell.style.setProperty("--wizard-shell-height", `${availableHeight}px`);
    };

    const resizeObserver = pageWrapper ? new ResizeObserver(fitShellToViewport) : undefined;
    if (pageWrapper) {
      resizeObserver?.observe(pageWrapper);
    }
    const animationFrame = window.requestAnimationFrame(fitShellToViewport);
    window.addEventListener("resize", fitShellToViewport);

    onCleanup(() => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", fitShellToViewport);
      shell.style.removeProperty("--wizard-shell-height");
    });
  },
  { flush: "post" },
);

function handleReset() {
  caughtError.value = null;
  resetWizard();
}

function handleReload() {
  window.location.reload();
}

watch(
  [currentStepIndex, selectedWizard],
  ([index, wizard]) => {
    if (index > -1 && !wizard) {
      console.warn("[Wizards] No wizard selected, redirecting to selection page");
      setCurrentStepIndex(-1);
    }
  },
  { immediate: true },
);
</script>

<template>
  <div
    ref="shellRef"
    :class="[
      $style.shell,
      {
        [$style.atlasShell]: isAtlas,
        [$style.atlasSelectionShell]: isAtlas && currentStepIndex === -1,
      },
    ]"
    data-testid="wizard-shell"
    :data-atlas-wizard-step="isAtlas && currentStepIndex >= 0 ? '' : undefined"
  >
    <main :class="$style.content">
      <div v-if="caughtError" :class="$style.boundary" role="alert">
        <h2>Something went wrong</h2>
        <p>{{ caughtError.message || "An unexpected error occurred" }}</p>
        <div :class="$style.boundaryActions">
          <button type="button" @click="handleReset">Try Again</button>
          <button type="button" @click="handleReload">Reload Page</button>
        </div>
        <pre v-if="isDev && caughtError.stack" :class="$style.boundaryStack">{{ caughtError.stack }}</pre>
      </div>
      <div v-else-if="view.kind === 'error'" :class="$style.error" role="alert">
        <h2>Configuration Error</h2>
        <p>{{ view.message }}</p>
        <button type="button" @click="setCurrentStepIndex(-1)">Back to Selection</button>
      </div>
      <component :is="view.component" v-else />
    </main>
  </div>
</template>

<!--
  A CSS module, not scoped styles: scoped styles keep plain class names, which
  global rules from other portal apps can also match. Module class names are
  hashed, as in the React WizardShell.module.css.
-->
<style module>
.shell {
  display: flex;
  flex-direction: column;
  height: var(--wizard-shell-height, calc(100vh - 56px));
  overflow-y: auto;
  background-color: rgb(242, 240, 241);
  font-family: var(--wizard-font-family);
}

.shell > .content {
  flex: 1 0 auto;
  margin: 2rem;
  background-color: white;
  border-radius: 16px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
  display: flex;
  flex-direction: column;
}

/* Atlas already supplies the page background and card around analysis tabs. */
.atlasShell {
  background: transparent;
}

.atlasShell > .content {
  margin: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.atlasSelectionShell {
  height: auto;
  overflow-y: visible;
}

/* Hide Atlas's page header and tab rail while a wizard step is open. */
:global(.page-card:has(.v-window-item--active [data-atlas-wizard-step]) .page-header),
:global(.page-card:has(.v-window-item--active [data-atlas-wizard-step]) .analysis-hub__tabs-rail) {
  display: none;
}

.error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  text-align: center;
}

.error h2 {
  margin: 0 0 1rem 0;
  font-size: 1.5rem;
  color: #d32f2f;
}

.error p {
  margin: 0 0 1.5rem 0;
  font-size: 1rem;
  color: #666666;
}

.error button {
  padding: 0.5rem 1rem;
  font-size: 1rem;
  background-color: #1976d2;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}

.error button:hover {
  background-color: #1565c0;
}

/* Error boundary fallback (was inline styles in ErrorBoundary.tsx) */
.boundary {
  padding: 2rem;
  text-align: center;
}

.boundaryActions {
  margin-top: 1rem;
  display: flex;
  gap: 1rem;
  justify-content: center;
}

.boundaryActions button {
  padding: 0.5rem 1rem;
}

.boundaryStack {
  margin: 2rem auto 0;
  max-width: 800px;
  padding: 1rem;
  overflow: auto;
  text-align: left;
  background: #f5f5f5;
  border-radius: 4px;
}
</style>
