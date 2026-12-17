<script setup lang="ts">
/**
 * One wizard form field, rendered by StepForm.vue for each configured field.
 */
import { computed, inject } from "vue";
import type { FieldDefinition } from "../types/wizard";
import { getYearOrderError, isFieldDisabledByGroupLimit, type ResolvedWizardFieldGroup } from "../utils/wizardSections";
import { D2eSelect } from "@d2e/ui";
import { FieldLabel } from "./FieldLabel";
import TypeaheadField from "./TypeaheadField.vue";
import styles from "./StepForm.module.css";
import { getFieldErrorId, getGroupErrorId, joinIds, wizardFormContextKey } from "./wizardFormContext";

const props = defineProps<{
  field: FieldDefinition;
  group?: ResolvedWizardFieldGroup;
}>();

const context = inject(wizardFormContextKey)!;
const { form } = context;

const START_YEAR = 1900;
const currentYear = new Date().getFullYear();
const yearItems = Array.from({ length: currentYear - START_YEAR + 1 }, (_, i) => String(currentYear - i)).map(
  (year) => ({ value: year, label: year }),
);
/** Each list starts with a blank choice, as the native selects did, so a chosen year can be cleared. */
const fromYearItems = [{ value: "", label: "From year" }, ...yearItems];
const toYearItems = [{ value: "", label: "To year" }, ...yearItems];

const id = computed(() => props.field.id);
const fieldError = computed(() => form.errors[id.value]);
const errorId = computed(() => getFieldErrorId(id.value));
const groupErrorId = computed(() =>
  props.group && context.groupErrors.value[props.group.id] ? getGroupErrorId(props.group.id) : undefined,
);
const describedBy = computed(() => joinIds(!!fieldError.value && errorId.value, groupErrorId.value));
const inputClass = (invalid: boolean) => `${styles.input} ${invalid ? styles.inputError : ""}`;

const isTypeahead = computed(
  () => props.field.type === "text" && !!props.field.configPath && !!context.configMeta.value,
);
const excludeDescendantsKey = computed(() => `${id.value}_excludeDescendants`);
const isConditionField = computed(() => id.value.startsWith("condition"));
const showsExcludeDescendants = computed(() => isConditionField.value && !!form.values[id.value]);

const disabledByGroupLimit = computed(() =>
  props.group ? isFieldDisabledByGroupLimit(props.group, id.value, form.values) : false,
);
const limitHelpId = computed(() => `${id.value}-limit-help`);
const groupLimitTitle = computed(() => {
  const group = props.group;
  if (!group) return "";
  return `Only ${group.validation?.maxAnswered} of the ${group.fields.length === 3 ? "three" : group.fields.length} fields`;
});
const groupLimitBody = computed(
  () => `(${props.group?.fields.map((groupField) => groupField.label).join(", ")}) can be filled in at the same time.`,
);

const fromName = computed(() => `${id.value}_from`);
const toName = computed(() => `${id.value}_to`);
const yearOrderError = computed(() => getYearOrderError(form.values[fromName.value], form.values[toName.value]));
const yearFromError = computed(() => form.errors[fromName.value]);
const isYearToInvalid = computed(() => !!form.errors[toName.value] || !!yearOrderError.value);
const yearRangeErrorMessage = computed(
  () => yearFromError.value || form.errors[toName.value] || yearOrderError.value || undefined,
);
const yearDescribedBy = computed(() => joinIds(!!yearRangeErrorMessage.value && errorId.value, groupErrorId.value));

const textValue = (name: string) => String(form.values[name] ?? "");
/** D2eSelect shows its label in place of an empty value only for null. */
const selectValue = (name: string) => textValue(name) || null;
/** A required year picker's red asterisk is drawn by CSS (.requiredSelect): D2eSelect takes its label as plain text. */
const yearSelectClass = computed(() => (props.field.required ? styles.requiredSelect : undefined));

/**
 * The year pickers have no chevron and their list follows the #131 menu list
 * design (styled in global.css under .wizard-select-menu). D2eSelect's own
 * menu classes are carried through, since contentClass replaces them.
 */
const YEAR_MENU_PROPS = { contentClass: "v-select__content d2e-select__menu wizard-select-menu" };

/** D2eSelect exposes no focus(); focus goes to its input, as with a native select. */
const bindSelect = (name: string) => (component: unknown) =>
  form.bindElement(name)((component as { $el?: Element } | null)?.$el?.querySelector?.("input") ?? null);
const onText = (name: string, event: Event) => form.setValue(name, (event.target as HTMLInputElement).value);
const onChecked = (name: string, event: Event) => form.setValue(name, (event.target as HTMLInputElement).checked);
</script>

<template>
  <!-- Text with a config path: typeahead search -->
  <div v-if="isTypeahead" :class="styles.fieldGroup">
    <div :class="styles.inputWithToggle">
      <TypeaheadField
        :ref="form.bindElement(id)"
        :field-id="id"
        :label="field.label"
        :required="field.required"
        :placeholder="field.placeholder"
        :config-path="field.configPath!"
        :config-meta="context.configMeta.value!"
        :dataset-id="context.datasetId()"
        :default-value="String(context.initialFormData[id] ?? '')"
        :invalid="!!fieldError"
        :described-by="describedBy"
        :allow-free-text="field.allowFreeText"
        :show-chevron="!isConditionField"
        @update:state="context.setTypeaheadState(id, $event)"
        @update:display-value="context.setDisplayValue(id, $event)"
        @update:model-value="form.setValue(id, $event)"
      />
      <div v-if="showsExcludeDescendants" :class="styles.wildcardToggle">
        <input
          :id="excludeDescendantsKey"
          type="checkbox"
          :name="excludeDescendantsKey"
          :checked="!!form.values[excludeDescendantsKey]"
          @change="onChecked(excludeDescendantsKey, $event)"
        />
        <label :for="excludeDescendantsKey">Exclude descendants</label>
      </div>
    </div>
    <span v-if="fieldError" :id="errorId" :class="styles.errorMessage" role="alert">{{ fieldError }}</span>
  </div>

  <!-- Year range: two design-system selects under one caption (project#131). -->
  <div v-else-if="field.type === 'yearRange'" :class="styles.fieldGroup">
    <FieldLabel :label="field.label" :required="field.required" />
    <div :class="styles.groupInputs">
      <D2eSelect
        :id="fromName"
        :ref="bindSelect(fromName)"
        label="From year"
        :class="yearSelectClass"
        :items="fromYearItems"
        :model-value="selectValue(fromName)"
        :error="!!yearFromError"
        :aria-invalid="String(!!yearFromError)"
        :aria-describedby="yearDescribedBy"
        menu-icon=""
        :menu-props="YEAR_MENU_PROPS"
        size="sm"
        hide-details
        @update:model-value="form.setValue(fromName, $event ?? '')"
      />
      <span :class="styles.groupSeparator">-</span>
      <D2eSelect
        :id="toName"
        :ref="bindSelect(toName)"
        label="To year"
        :class="yearSelectClass"
        :items="toYearItems"
        :model-value="selectValue(toName)"
        :error="isYearToInvalid"
        :aria-invalid="String(isYearToInvalid)"
        :aria-describedby="yearDescribedBy"
        menu-icon=""
        :menu-props="YEAR_MENU_PROPS"
        size="sm"
        hide-details
        @update:model-value="form.setValue(toName, $event ?? '')"
      />
    </div>
    <span v-if="yearRangeErrorMessage" :id="errorId" :class="styles.errorMessage" role="alert">{{
      yearRangeErrorMessage
    }}</span>
  </div>

  <div v-else-if="field.type === 'num'" :class="styles.fieldGroup">
    <div
      :class="[
        styles.outlinedField,
        styles.numericInputAnchor,
        disabledByGroupLimit ? styles.outlinedFieldDisabled : '',
      ]"
      :tabindex="disabledByGroupLimit ? 0 : undefined"
      :aria-describedby="disabledByGroupLimit ? limitHelpId : undefined"
    >
      <input
        :id="id"
        :ref="form.bindElement(id)"
        type="text"
        :placeholder="field.placeholder || 'e.g. >=60, [50-80]'"
        :class="inputClass(!!fieldError)"
        :aria-invalid="!!fieldError"
        :aria-describedby="joinIds(!!fieldError && errorId, groupErrorId, disabledByGroupLimit && limitHelpId)"
        :disabled="disabledByGroupLimit"
        :name="id"
        :value="textValue(id)"
        @input="onText(id, $event)"
      />
      <!-- The "i" sits right after the label, as in the React wizard and the project#131 design. -->
      <span :class="styles.labelRow">
        <FieldLabel :for="id" :label="field.label" :required="field.required" />
        <span :class="styles.infoTooltip">
          <!-- prettier-ignore -->
          <button type="button" :class="styles.infoButton" :aria-label="`${field.label} valid formats`" :aria-describedby="`${id}-numeric-help`">i</button>
          <span :id="`${id}-numeric-help`" role="tooltip" :class="styles.infoTooltipContent">
            <span>Valid format:</span>
            <ul>
              <li>Enter a single value</li>
              <li>&gt; or &lt; for greater/less than</li>
              <li>&gt;= or &lt;= for greater than or equal to/less than or equal to</li>
              <li>[x-y] or ]x-y[ for an interval including or excluding the endpoints</li>
              <li v-if="field.allowNegative === true">(-x) for negative values</li>
            </ul>
            <span>E.g: &gt;=60, [50-80]</span>
          </span>
        </span>
      </span>
      <span
        v-if="disabledByGroupLimit"
        :id="limitHelpId"
        role="tooltip"
        :class="`${styles.infoTooltipContent} ${styles.limitTooltipContent}`"
      >
        <strong>{{ groupLimitTitle }}</strong>
        <span>{{ groupLimitBody }}</span>
      </span>
    </div>
    <span v-if="fieldError" :id="errorId" :class="styles.errorMessage" role="alert">{{ fieldError }}</span>
  </div>

  <div v-else-if="field.type === 'text'" :class="styles.fieldGroup">
    <div :class="styles.outlinedField">
      <!-- A blank placeholder lets CSS see when the field is empty (:placeholder-shown). -->
      <input
        :id="id"
        :ref="form.bindElement(id)"
        type="text"
        :placeholder="field.placeholder || ' '"
        :class="inputClass(!!fieldError)"
        :aria-invalid="!!fieldError"
        :aria-describedby="describedBy"
        :name="id"
        :value="textValue(id)"
        @input="onText(id, $event)"
      />
      <FieldLabel :for="id" :label="field.label" :required="field.required" />
    </div>
    <span v-if="fieldError" :id="errorId" :class="styles.errorMessage" role="alert">{{ fieldError }}</span>
  </div>

  <!-- "time" is a date input too, as before the Vue port (#3678). -->
  <div v-else-if="field.type === 'datetime' || field.type === 'time'" :class="styles.fieldGroup">
    <div :class="styles.outlinedField">
      <input
        :id="id"
        :ref="form.bindElement(id)"
        type="date"
        :aria-label="field.placeholder || field.label"
        :class="inputClass(!!fieldError)"
        :aria-invalid="!!fieldError"
        :aria-describedby="describedBy"
        :name="id"
        :value="textValue(id)"
        @input="onText(id, $event)"
      />
      <FieldLabel :for="id" :label="field.label" :required="field.required" />
    </div>
    <span v-if="fieldError" :id="errorId" :class="styles.errorMessage" role="alert">{{ fieldError }}</span>
  </div>

  <div v-else :class="styles.fieldGroup">
    <FieldLabel :label="field.label" :required="field.required" />
    <div
      :ref="field.required ? form.bindElement(id) : undefined"
      :tabindex="field.required ? -1 : undefined"
      :class="styles.unsupported"
      :aria-invalid="!!fieldError"
      :aria-describedby="describedBy"
    >
      Unsupported field type: {{ field.type }}
    </div>
    <span v-if="fieldError" :id="errorId" :class="styles.errorMessage" role="alert">{{ fieldError }}</span>
  </div>
</template>
