<script setup lang="ts">
/**
 * The wizard form step: layout, validation, submit and the dashboard.
 *
 * Behaviour, markup and submitted data are pinned by
 * src/__parity__/stepForm.scenarios.ts, recorded from the React version this
 * replaced (#3678). Form state comes from useWizardForm.
 */
import { computed, provide, shallowRef, watch } from "vue";
import { storeToRefs } from "pinia";
import { listAtlasSources, resolveAtlasSourceKey } from "../api/atlasSourceApi";
import { fetchCdwConfig, type ConfigMeta } from "../config/cdwConfig";
import { resolveWizardFormNote } from "../config/wizardDefinitions";
import { useWizardDashboardFlow } from "../composables/useWizardDashboardFlow";
import { useWizardForm, type FieldRule, type FormValues } from "../composables/useWizardForm";
import { usePortalPropsStore } from "../stores/portalProps";
import { useWizardStore } from "../stores/wizard";
import type { FieldDefinition, FormStepConfig } from "../types/wizard";
import { buildWizardSubmitPayload, generateFormSubmitDeepLink } from "../utils/deepLinks";
import { validateNumericExpression } from "../utils/numericExpression";
import { validateTypeahead } from "../utils/typeahead";
import {
  getFieldGroupCompletionHint,
  getFirstInvalidTarget,
  getFormGroupValidationErrors,
  getYearRangeErrors,
  resolveWizardFormLayout,
} from "../utils/wizardSections";
import AnalyticsIcon from "./AnalyticsIcon.vue";
import DataSourceField from "./DataSourceField.vue";
import type { TypeaheadState } from "./TypeaheadField.vue";
import WizardDashboardModal from "./WizardDashboardModal.vue";
import WizardField from "./WizardField.vue";
import styles from "./StepForm.module.css";
import { getGroupElementId, getGroupErrorId, wizardFormContextKey } from "./wizardFormContext";

// Keep the legacy Cohort Builder action available for a one-line re-enable.
// Standalone Wizards currently exposes only the direct dashboard action
// (VUE_PORT_PLAN.md C1).
const SHOW_COHORT_BUILDER_ACTION = false;

const wizardStore = useWizardStore();
const { selectedWizard, formData, currentStepConfig } = storeToRefs(wizardStore);
const { props: portalProps } = storeToRefs(usePortalPropsStore());

const configMeta = shallowRef<ConfigMeta | null>(null);
const atlasSourceName = shallowRef("");
const displayValues: Record<string, string> = {};
const typeaheadStates = new Map<string, TypeaheadState>();

const formLayout = computed(() =>
  resolveWizardFormLayout(selectedWizard.value?.fields || [], selectedWizard.value?.sections),
);
const renderedFields = computed(() => [
  ...formLayout.value.sections.flatMap((section) => section.groups.flatMap((group) => group.fields)),
  ...formLayout.value.ungroupedFields,
]);
const isTypeahead = (field: FieldDefinition) => field.type === "text" && !!field.configPath && !!configMeta.value;

/**
 * Starting values, as react-hook-form ends up with them: the earlier form
 * data, "exclude descendants" defaults for every condition field, and ""
 * for every rendered input that has no value yet (react-hook-form reads
 * the empty input when it registers it, so "" is what it submits).
 */
function buildDefaultValues(): FormValues {
  const values: FormValues = { ...formData.value };
  for (const field of selectedWizard.value?.fields ?? []) {
    const key = `${field.id}_excludeDescendants`;
    if (field.id.startsWith("condition") && values[key] === undefined) {
      values[key] = field.excludeDescendantsByDefault === true;
    }
  }
  for (const field of renderedFields.value) {
    const names = field.type === "yearRange" ? [`${field.id}_from`, `${field.id}_to`] : [field.id];
    const isInput = ["text", "num", "datetime", "time", "yearRange"].includes(field.type);
    for (const name of names) {
      if (isInput && values[name] === undefined) values[name] = "";
    }
  }
  return values;
}

function rulesFor(field: FieldDefinition): Record<string, FieldRule> {
  const required = field.required ? `${field.label} is required` : false;
  if (isTypeahead(field)) {
    return {
      [field.id]: {
        validate: (value) =>
          validateTypeahead({
            label: field.label,
            required: field.required,
            allowFreeText: field.allowFreeText === true,
            value,
            inputText: typeaheadStates.get(field.id)?.inputText ?? "",
            hasSelection: typeaheadStates.get(field.id)?.hasSelection ?? false,
          }),
      },
    };
  }
  switch (field.type) {
    case "yearRange": {
      const from = `${field.id}_from`;
      const to = `${field.id}_to`;
      return {
        [from]: {
          deps: [to],
          validate: (value, values) => getYearRangeErrors(value, values[to], field.required).from ?? true,
        },
        [to]: {
          deps: [from],
          validate: (value, values) => getYearRangeErrors(values[from], value, field.required).to ?? true,
        },
      };
    }
    case "num":
      return {
        [field.id]: {
          required,
          validate: (value) => {
            const status = validateNumericExpression(value as string, { allowNegative: field.allowNegative === true });
            if (status === "negative-not-allowed") return `Negative values are not allowed for ${field.label}`;
            if (status === "invalid-format") return "Invalid expression. Examples: >=60, >50, [50-80], 60";
            return true;
          },
        },
      };
    case "text":
    case "datetime":
    case "time":
      return { [field.id]: { required } };
    default:
      // Unsupported types are only validated when required.
      return field.required ? { [field.id]: { required } } : {};
  }
}

const form = useWizardForm({
  defaultValues: buildDefaultValues(),
  rules: () => Object.assign({}, ...renderedFields.value.map(rulesFor)),
});

const groupErrors = computed(() =>
  form.isSubmitted.value ? getFormGroupValidationErrors(formLayout.value, form.values) : {},
);

provide(wizardFormContextKey, {
  form,
  configMeta,
  datasetId: () => portalProps.value.datasetId,
  initialFormData: { ...formData.value },
  groupErrors,
  setTypeaheadState: (fieldId, state) => typeaheadStates.set(fieldId, state),
  setDisplayValue(fieldId, displayValue) {
    if (displayValue) displayValues[fieldId] = displayValue;
    else delete displayValues[fieldId];
  },
});

watch(
  () => portalProps.value.datasetId,
  (datasetId) => {
    void fetchCdwConfig(datasetId).then(({ meta }) => {
      configMeta.value = meta;
    });
  },
  { immediate: true },
);

watch(
  () => [portalProps.value.datasetId, portalProps.value.getToken, portalProps.value.isAtlas] as const,
  ([datasetId, getToken, isAtlas], _old, onCleanup) => {
    if (isAtlas !== true) return;
    let active = true;
    onCleanup(() => {
      active = false;
    });
    atlasSourceName.value = "";
    listAtlasSources(getToken)
      .then((sources) => {
        if (!active) return;
        const sourceKey = resolveAtlasSourceKey(sources, datasetId);
        atlasSourceName.value =
          sources.find((source) => source.sourceKey === sourceKey)?.sourceName || "Data source unavailable";
      })
      .catch(() => {
        if (active) atlasSourceName.value = "Data source unavailable";
      });
  },
  { immediate: true },
);

const dashboardFlow = useWizardDashboardFlow({
  datasetId: () => portalProps.value.datasetId,
  username: () => portalProps.value.username,
  ensureCache: () => wizardStore.ensureBookmarkCache(),
  refreshCache: () => wizardStore.refreshBookmarkCache(),
});

function focusFirstFieldInGroup(groupId: string) {
  const groupElement = document.getElementById(getGroupElementId(groupId));
  groupElement?.scrollIntoView({ block: "center" });
  groupElement?.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled)")?.focus();
}

/** Focuses the first invalid field or group in display order; true if there was one. */
function focusFirstInvalid(fieldErrorNames: string[], values: FormValues): boolean {
  const target = getFirstInvalidTarget(
    formLayout.value,
    fieldErrorNames,
    getFormGroupValidationErrors(formLayout.value, values),
  );
  if (target?.kind === "field") form.focus(target.name);
  if (target?.kind === "group") focusFirstFieldInGroup(target.groupId);
  return target !== null;
}

const submitWith = (handler: (data: FormValues) => void | Promise<void>) =>
  form.handleSubmit(
    (data) => (focusFirstInvalid([], data) ? undefined : handler(data)),
    (fieldErrors) => {
      focusFirstInvalid(Object.keys(fieldErrors), form.getValues());
    },
  );

const wizardFields = (wizardOnly: boolean) =>
  (selectedWizard.value?.fields ?? []).filter((field) => (field.isWizardField === true) === wizardOnly);

// The Cohort Builder deep link; unreachable while SHOW_COHORT_BUILDER_ACTION is false.
async function onSubmit(data: FormValues) {
  const combinedFormData = { ...formData.value, ...data };
  wizardStore.updateFormData(data);

  const submitAction = (currentStepConfig.value?.config as FormStepConfig | undefined)?.submitAction || "next-step";
  console.log("[Wizards StepForm] Submit action:", submitAction);

  if (submitAction !== "deep-link") {
    wizardStore.goForward();
    return;
  }
  try {
    const wizard = selectedWizard.value;
    if (!wizard) {
      console.error("[Wizards StepForm] Cannot generate deep link: No wizard selected");
      wizardStore.goForward();
      return;
    }
    const datasetId = portalProps.value.datasetId;
    const { config: cdwConfig, meta } = await fetchCdwConfig(datasetId);
    const deepLinkUrl = generateFormSubmitDeepLink(
      wizardFields(false),
      combinedFormData,
      meta,
      datasetId,
      cdwConfig.chartOptions,
      cdwConfig,
      wizardFields(true),
      wizard.id,
      displayValues,
    );
    console.log("[Wizards StepForm] Generated deep link:", deepLinkUrl);
    window.location.href = deepLinkUrl;
  } catch (error) {
    console.error("[Wizards StepForm] Failed to generate deep link:", error);
    wizardStore.goForward();
  }
}

function onOpenDashboard(data: FormValues) {
  const combinedFormData = { ...formData.value, ...data };
  wizardStore.updateFormData(data);
  dashboardFlow.openDashboard(async () => {
    const wizard = selectedWizard.value;
    const datasetId = portalProps.value.datasetId;
    if (!wizard || !datasetId) throw new Error("Missing Wizard context");
    const { config: cdwConfig, meta } = await fetchCdwConfig(datasetId);
    const payload = buildWizardSubmitPayload(
      wizardFields(false),
      combinedFormData,
      meta,
      datasetId,
      cdwConfig.chartOptions,
      cdwConfig,
      wizardFields(true),
      wizard.id,
      displayValues,
    );
    return { ...payload, configMeta: meta };
  });
}

/** Enter in a field must not submit the form; buttons keep their Enter. */
function preventEnterSubmit(event: KeyboardEvent) {
  if (event.key === "Enter" && (event.target as HTMLElement).tagName !== "BUTTON") event.preventDefault();
}

const submitLabel = computed(
  () => (currentStepConfig.value?.config as FormStepConfig | undefined)?.submitLabel || "Next",
);
const formNote = computed(() => resolveWizardFormNote(selectedWizard.value?.formNote));
const isAtlas = computed(() => portalProps.value.isAtlas === true);
const handleBack = () => (isAtlas.value ? wizardStore.resetWizard() : wizardStore.goBack());
const columnsClass = (columns = 2) =>
  columns === 1 ? styles.oneColumn : columns === 3 ? styles.threeColumns : styles.twoColumns;
</script>

<template>
  <div v-if="!selectedWizard" :class="styles.container">
    <div :class="styles.header">
      <h2>Error</h2>
    </div>
    <p>Error: No wizard selected. Please return to wizard selection.</p>
  </div>

  <div v-else :class="styles.container">
    <div :class="styles.titleBar">
      <div :class="styles.titleRow">
        <button
          type="button"
          :class="styles.backIconButton"
          aria-label="Back to wizard selection"
          title="Back to wizard selection"
          @click="handleBack"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.42-1.41L7.83 13H20v-2Z" />
          </svg>
        </button>
        <h2>{{ selectedWizard.name }}</h2>
      </div>
      <div v-if="isAtlas" :class="styles.dataSource">
        <DataSourceField :source-name="atlasSourceName || 'Loading data source...'" />
      </div>
    </div>

    <div v-if="selectedWizard.description" :class="styles.description">{{ selectedWizard.description }}</div>
    <div v-if="formNote" :class="styles.note">{{ formNote }}</div>

    <hr :class="styles.divider" />

    <form
      :class="styles.form"
      :aria-label="`${selectedWizard.name} form`"
      @submit="submitWith(onSubmit)($event)"
      @keydown="preventEnterSubmit"
    >
      <div v-if="formLayout.sections.length === 0" :class="styles.formFields">
        <WizardField v-for="field in formLayout.ungroupedFields" :key="field.id" :field="field" />
      </div>
      <div v-else :class="styles.sections">
        <section
          v-for="(section, index) in formLayout.sections"
          :key="section.id"
          :class="styles.section"
          :aria-labelledby="`wizard-section-${section.id}`"
        >
          <!-- prettier-ignore -->
          <h2 :id="`wizard-section-${section.id}`" :class="styles.sectionTitle"><span :class="styles.sectionNumber">{{ index + 1 }}</span>{{ section.title }}</h2>
          <div :class="styles.sectionContent">
            <div
              v-for="group in section.groups"
              :id="getGroupElementId(group.id)"
              :key="group.id"
              :class="styles.sectionGroup"
            >
              <div v-if="group.label" :class="styles.groupHeader">
                <div :class="styles.groupTitleRow">
                  <!-- prettier-ignore -->
                  <h3 :aria-label="(group.validation?.minAnswered ?? 0) > 0 ? `${group.label}, required group` : undefined">{{ group.label }}<span v-if="(group.validation?.minAnswered ?? 0) > 0" :class="styles.groupRequiredAsterisk" aria-hidden="true"> *</span></h3>
                  <span v-if="getFieldGroupCompletionHint(group)" :class="styles.infoTooltip">
                    <!-- prettier-ignore -->
                    <button type="button" :class="styles.infoButton" :aria-label="`${group.label} requirements`" :aria-describedby="`${group.id}-requirements`">i</button>
                    <span :id="`${group.id}-requirements`" role="tooltip" :class="styles.infoTooltipContent">{{
                      getFieldGroupCompletionHint(group)
                    }}</span>
                  </span>
                </div>
              </div>
              <div :class="`${styles.fieldGrid} ${columnsClass(group.columns)}`">
                <WizardField v-for="field in group.fields" :key="field.id" :field="field" :group="group" />
              </div>
              <span
                v-if="groupErrors[group.id]"
                :id="getGroupErrorId(group.id)"
                :class="styles.errorMessage"
                role="alert"
                >{{ groupErrors[group.id] }}</span
              >
            </div>
          </div>
        </section>
        <section
          v-if="formLayout.ungroupedFields.length > 0"
          :class="styles.section"
          aria-labelledby="wizard-section-additional"
        >
          <!-- prettier-ignore -->
          <h2 id="wizard-section-additional" :class="styles.sectionTitle"><span :class="styles.sectionNumber">{{ formLayout.sections.length + 1 }}</span>Additional</h2>
          <div :class="styles.sectionContent">
            <div :class="`${styles.fieldGrid} ${styles.twoColumns}`">
              <WizardField v-for="field in formLayout.ungroupedFields" :key="field.id" :field="field" />
            </div>
          </div>
        </section>
      </div>

      <div :class="styles.buttonRow">
        <button type="button" :class="styles.button" @click="handleBack">Back</button>
        <div :class="styles.primaryActions">
          <button v-if="SHOW_COHORT_BUILDER_ACTION" type="submit" :class="`${styles.button} ${styles.buttonPrimary}`">
            <AnalyticsIcon /> {{ submitLabel }}
          </button>
          <button
            type="button"
            :disabled="dashboardFlow.state.value.isOpen"
            :aria-busy="String(dashboardFlow.state.value.isOpen && dashboardFlow.state.value.status !== 'ready')"
            :class="`${styles.button} ${styles.buttonPrimary}`"
            @click="submitWith(onOpenDashboard)()"
          >
            <AnalyticsIcon /> {{ submitLabel }}
          </button>
        </div>
      </div>
    </form>
    <WizardDashboardModal
      :state="dashboardFlow.state.value"
      :dataset-id="portalProps.datasetId"
      :get-token="portalProps.getToken"
      @close="dashboardFlow.close"
      @retry="dashboardFlow.retry"
    />
  </div>
</template>
