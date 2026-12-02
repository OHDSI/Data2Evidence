<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useWizardStore } from "../stores/wizard";
import type { IntroStepConfig } from "../types/wizard";

const store = useWizardStore();
const { selectedWizard, currentStepConfig } = storeToRefs(store);
const { goBack, goForward } = store;

const introConfig = computed(() => currentStepConfig.value?.config as IntroStepConfig | undefined);
const title = computed(() => currentStepConfig.value?.title || selectedWizard.value?.name);
const inputs = computed(() => introConfig.value?.inputs || selectedWizard.value?.fields.map((f) => f.label) || []);
// The React version fell back to `selectedWizard.resultActions`, which wizard
// definitions do not have, so outputs only come from the step config.
const outputs = computed(() => introConfig.value?.outputs || []);
</script>

<template>
  <div :class="$style.container">
    <div v-if="!selectedWizard" :class="$style.section" role="alert">
      <p>Error: No wizard selected. Please return to wizard selection.</p>
    </div>

    <template v-else>
      <div :class="$style.header">
        <h2>{{ title }}</h2>
      </div>

      <div :class="$style.section">
        <p :class="$style.description">{{ selectedWizard.description }}</p>
      </div>

      <div :class="$style.section">
        <h3 :class="$style.sectionTitle">Required Inputs</h3>
        <ul :class="$style.list" aria-label="Required Inputs">
          <li v-for="(input, index) in inputs" :key="index" :class="$style.listItem">{{ input }}</li>
        </ul>
      </div>

      <div :class="$style.section">
        <h3 :class="$style.sectionTitle">Expected Outputs</h3>
        <ul :class="$style.list" aria-label="Expected Outputs">
          <li v-for="(output, index) in outputs" :key="index" :class="$style.listItem">{{ output }}</li>
        </ul>
      </div>

      <div :class="$style.buttonRow">
        <button type="button" :class="$style.button" @click="goBack">Back</button>
        <button type="button" :class="[$style.button, $style.buttonPrimary]" @click="goForward">Start Wizard</button>
      </div>
    </template>
  </div>
</template>

<!--
  A CSS module, not scoped styles: scoped styles keep plain class names, which
  global rules from other portal apps can also match. Module class names are
  hashed, as in the React StepIntro.module.css.
-->
<style module>
.container {
  padding: 20px;
  max-width: 1200px;
  margin: 0 auto;
}

.header {
  margin-bottom: 24px;
}

.header h2 {
  margin: 0 0 8px 0;
  font-size: 24px;
  font-weight: 600;
}

.section {
  margin-bottom: 24px;
  padding: 16px;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  background: #fafafa;
}

.description {
  margin: 0;
  font-size: 16px;
  line-height: 1.5;
  color: #333;
}

.sectionTitle {
  margin: 0 0 12px 0;
  font-size: 18px;
  font-weight: 600;
  color: #333;
}

.list {
  margin: 0;
  padding-left: 24px;
}

.listItem {
  margin-bottom: 8px;
  font-size: 14px;
  color: #555;
  line-height: 1.4;
}

.listItem:last-child {
  margin-bottom: 0;
}

.buttonRow {
  display: flex;
  gap: 12px;
  justify-content: flex-start;
  margin-top: 24px;
}

.button {
  padding: 10px 20px;
  font-size: 14px;
  font-weight: 500;
  border: 1px solid #ddd;
  border-radius: 4px;
  background: #fff;
  color: #333;
  cursor: pointer;
  transition: all 0.2s ease;
}

.button:hover {
  border-color: #0066cc;
  background: #f5f5f5;
}

.button:focus {
  outline: 2px solid #0066cc;
  outline-offset: 2px;
}

.buttonPrimary {
  background: #0066cc;
  color: #fff;
  border-color: #0066cc;
}

.buttonPrimary:hover {
  background: #0052a3;
  border-color: #0052a3;
}
</style>
