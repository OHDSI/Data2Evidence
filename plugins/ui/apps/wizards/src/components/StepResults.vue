<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import { useWizardStore } from "../stores/wizard";

const store = useWizardStore();
const { selectedWizard, currentStepConfig, formData } = storeToRefs(store);
const { goBack } = store;

const title = computed(() => currentStepConfig.value?.title || "Wizard Complete!");

// One row per form value, labelled with the field's label when the wizard has one.
const summary = computed(() =>
  Object.entries(formData.value).map(([fieldId, value]) => ({
    fieldId,
    label: selectedWizard.value?.fields.find((f) => f.id === fieldId)?.label ?? fieldId,
    value: String(value),
  })),
);

// The React version also had an "Available Actions" section, built from
// `selectedWizard.resultActions`. Wizard definitions have never had that field
// (and the `ResultAction` type no longer exists), so it is not ported.
</script>

<template>
  <div :class="$style.container">
    <template v-if="!selectedWizard">
      <div :class="$style.header">
        <h2>Error</h2>
      </div>
      <p role="alert">Error: No wizard selected. Please return to wizard selection.</p>
    </template>

    <template v-else>
      <div :class="$style.header">
        <h2>{{ title }}</h2>
      </div>

      <div :class="$style.section">
        <h3 :class="$style.sectionTitle">Configuration Summary</h3>
        <div :class="$style.summaryList" data-testid="summary-list">
          <div v-for="row in summary" :key="row.fieldId" :class="$style.summaryItem" data-testid="summary-item">
            <span :class="$style.summaryLabel">{{ row.label }}:</span>
            <span :class="$style.summaryValue">{{ row.value }}</span>
          </div>
        </div>
      </div>

      <div :class="$style.buttonRow">
        <button type="button" :class="$style.button" @click="goBack">Back</button>
      </div>
    </template>
  </div>
</template>

<!--
  A CSS module, not scoped styles: scoped styles keep plain class names, which
  global rules from other portal apps can also match. Module class names are
  hashed, as in the React StepResults.module.css.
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

.sectionTitle {
  margin: 0 0 12px 0;
  font-size: 18px;
  font-weight: 600;
  color: #333;
}

.summaryList {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.summaryItem {
  display: flex;
  gap: 8px;
  font-size: 14px;
  line-height: 1.4;
}

.summaryLabel {
  font-weight: 600;
  color: #333;
  min-width: 150px;
}

.summaryValue {
  color: #555;
  word-break: break-word;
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
</style>
