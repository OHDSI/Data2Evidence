<script setup lang="ts">
import { onBeforeUnmount } from "vue";
import WizardShell from "./components/WizardShell.vue";
import { useWizardStore } from "./stores/wizard";

const wizardStore = useWizardStore();

onBeforeUnmount(() => wizardStore.disposeBookmarkCache());
</script>

<template>
  <WizardShell />
</template>
