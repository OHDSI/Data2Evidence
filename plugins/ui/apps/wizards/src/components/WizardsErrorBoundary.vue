<script setup lang="ts">
/**
 * The app's outermost error boundary, mounted around App by lifecycles.ts.
 *
 * WizardShell catches errors inside a step. An error outside a step (in App or
 * WizardShell itself) reaches this boundary, which replaces the app with the
 * "Wizards Error" panel the React wizard showed from single-spa-react's
 * errorBoundary: same heading, text and details. React's details held its
 * component stack; Vue has none, so they hold Vue's error source instead.
 */
import { onErrorCaptured, ref } from "vue";

const caught = ref<{ message: string; info: string } | null>(null);

onErrorCaptured((err, _instance, info) => {
  console.error("[Wizards] Error:", err, info);
  caught.value = { message: String(err), info: JSON.stringify({ info }, null, 2) };
  return false;
});
</script>

<template>
  <div v-if="caught" style="padding: 20px; color: red">
    <h2>Wizards Error</h2>
    <p>An error occurred while loading the Wizards application.</p>
    <details>
      <summary>Error Details</summary>
      <pre>{{ caught.message }}</pre>
      <pre>{{ caught.info }}</pre>
    </details>
  </div>
  <slot v-else />
</template>
