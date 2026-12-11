import { defineStore } from "pinia";
import { computed, ref, shallowRef, watch } from "vue";
import type { WizardStepConfig, WizardDefinition } from "../types/wizard";
import { usePortalPropsStore } from "./portalProps";
import { getWizardById } from "../config/wizardDefinitions";
import { setTokenGetter } from "../axios/request";
import { WizardBookmarkCacheController } from "../services/WizardBookmarkCacheController";

export const useWizardStore = defineStore("wizard", () => {
  const currentStepIndex = ref(-1);
  const selectedWizardId = ref<string | null>(null);
  const selectedWizard = ref<WizardDefinition | null>(null);
  const formData = ref<Record<string, any>>({});
  const portalPropsStore = usePortalPropsStore();

  const bookmarkController = new WizardBookmarkCacheController();
  const bookmarkCache = shallowRef(bookmarkController.getSnapshot());
  bookmarkController.subscribe(() => {
    bookmarkCache.value = bookmarkController.getSnapshot();
  });

  const currentStepConfig = computed<WizardStepConfig | null>(() => {
    if (currentStepIndex.value === -1) {
      return null;
    }

    if (!selectedWizard.value) {
      return null;
    }
    if (currentStepIndex.value < 0 || currentStepIndex.value >= selectedWizard.value.steps.length) {
      return null;
    }

    return selectedWizard.value.steps[currentStepIndex.value];
  });

  function setCurrentStepIndex(index: number) {
    currentStepIndex.value = index;
  }

  function updateFormData(data: Record<string, any>) {
    formData.value = { ...formData.value, ...data };
  }

  function goBack() {
    const newIndex = currentStepIndex.value - 1;
    if (newIndex < -1) {
      return;
    }
    if (newIndex === -1) {
      currentStepIndex.value = -1;
      selectedWizardId.value = null;
      selectedWizard.value = null;
      return;
    }
    currentStepIndex.value = newIndex;
  }

  function goForward() {
    if (currentStepIndex.value === -1) {
      currentStepIndex.value = 0;
      return;
    }

    if (!selectedWizard.value || selectedWizard.value.steps.length === 0) {
      return;
    }

    const maxIndex = selectedWizard.value.steps.length - 1;
    if (currentStepIndex.value >= maxIndex) {
      return;
    }

    currentStepIndex.value = currentStepIndex.value + 1;
  }

  async function selectWizard(id: string) {
    try {
      const wizard = await getWizardById(id, portalPropsStore.props.datasetId);
      selectedWizardId.value = id;
      selectedWizard.value = wizard || null;
      currentStepIndex.value = 0;
      formData.value = {};
    } catch (err) {
      console.error("[Wizards] Failed to select wizard:", err);
      throw err;
    }
  }

  function requireDatasetId(): string {
    const datasetId = portalPropsStore.props.datasetId;
    if (!datasetId) {
      throw new Error("A dataset is required to load Wizard bookmarks");
    }
    return datasetId;
  }

  function ensureBookmarkCache() {
    return bookmarkController.ensureReady(requireDatasetId());
  }

  function refreshBookmarkCache() {
    return bookmarkController.refresh(requireDatasetId());
  }

  function disposeBookmarkCache() {
    bookmarkController.dispose();
  }

  function resetWizard() {
    currentStepIndex.value = -1;
    selectedWizardId.value = null;
    selectedWizard.value = null;
    formData.value = {};
  }

  watch(
    () => portalPropsStore.props.getToken,
    (getToken) => {
      if (getToken) {
        setTokenGetter(getToken);
      }
    },
    { immediate: true },
  );

  watch(
    () => portalPropsStore.props.datasetId,
    () => resetWizard(),
  );

  watch(
    () => portalPropsStore.props.datasetId,
    (datasetId) => bookmarkController.setDataset(datasetId),
    { immediate: true },
  );

  return {
    currentStepIndex,
    selectedWizardId,
    selectedWizard,
    formData,
    resetWizard,
    setCurrentStepIndex,
    updateFormData,
    goBack,
    goForward,
    currentStepConfig,
    selectWizard,
    bookmarkCache,
    ensureBookmarkCache,
    refreshBookmarkCache,
    disposeBookmarkCache,
  };
});
