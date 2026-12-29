<script setup lang="ts">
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
