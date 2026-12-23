<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { fetchAttributeValues, type ConfigMeta } from "../config/cdwConfig";
import { filterAndSort, formatTypeaheadOption, type TypeaheadOption } from "../utils/typeahead";
import { FieldLabel } from "./FieldLabel";
import styles from "./StepForm.module.css";

export interface TypeaheadState {
  inputText: string;
  hasSelection: boolean;
}

const SEARCH_DELAY_MS = 300;

const props = withDefaults(
  defineProps<{
    fieldId: string;
    label: string;
    required?: boolean;
    placeholder?: string;
    configPath: string;
    configMeta: ConfigMeta;
    datasetId?: string;
    defaultValue?: string;
    invalid?: boolean;
    describedBy?: string;
    allowFreeText?: boolean;
    showChevron?: boolean;
  }>(),
  {
    required: false,
    placeholder: undefined,
    datasetId: undefined,
    defaultValue: "",
    invalid: false,
    describedBy: undefined,
    allowFreeText: false,
    showChevron: true,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
  "update:displayValue": [displayValue: string | null];
  "update:state": [state: TypeaheadState];
}>();

const inputText = ref(props.defaultValue);
const hasSelection = ref(!!props.defaultValue);
const options = ref<TypeaheadOption[]>([]);
const isOpen = ref(false);
const loading = ref(false);
const highlightIndex = ref(-1);
const wrapperRef = ref<HTMLDivElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

let lastQuery: string | null = null;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

const listId = `${props.fieldId}-listbox`;
const optionId = (index: number) => `${props.fieldId}-option-${index}`;
const isPicked = (option: TypeaheadOption) => hasSelection.value && formatTypeaheadOption(option) === inputText.value;

const emitState = () => emit("update:state", { inputText: inputText.value, hasSelection: hasSelection.value });

async function fetchOptions(query: string) {
  if (query === lastQuery) return;
  lastQuery = query;
  loading.value = true;
  try {
    const results = await fetchAttributeValues(props.configPath, props.configMeta, props.datasetId, query);
    options.value = filterAndSort(results, query);
  } catch {
    options.value = [];
  } finally {
    loading.value = false;
    highlightIndex.value = -1;
  }
}

function searchAfterPause(query: string) {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => fetchOptions(query), SEARCH_DELAY_MS);
}

function onFocus() {
  isOpen.value = true;
  void fetchOptions(inputText.value);
}

function onInput(text: string) {
  inputText.value = text;
  hasSelection.value = false;
  emitState();
  if (props.allowFreeText) {
    emit("update:modelValue", text);
    emit("update:displayValue", text || null);
  } else {
    emit("update:modelValue", "");
    emit("update:displayValue", null);
  }
  isOpen.value = true;
  highlightIndex.value = -1;
  searchAfterPause(text);
}

function select(option: TypeaheadOption) {
  inputText.value = formatTypeaheadOption(option);
  hasSelection.value = true;
  emitState();
  emit("update:displayValue", option.label);
  isOpen.value = false;
  highlightIndex.value = -1;
  emit("update:modelValue", option.value);
}

function onKeydown(event: KeyboardEvent) {
  if (!isOpen.value) return;

  if (event.key === "ArrowDown") {
    event.preventDefault();
    highlightIndex.value = Math.min(highlightIndex.value + 1, options.value.length - 1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    highlightIndex.value = Math.max(highlightIndex.value - 1, 0);
  } else if (event.key === "Enter" && highlightIndex.value >= 0) {
    event.preventDefault();
    const option = options.value[highlightIndex.value];
    if (option) select(option);
  } else if (event.key === "Escape") {
    isOpen.value = false;
  }
}

function onDocumentMousedown(event: MouseEvent) {
  if (wrapperRef.value && !wrapperRef.value.contains(event.target as Node)) {
    isOpen.value = false;
  }
}

watch(
  () => [props.configPath, props.configMeta, props.datasetId] as const,
  () => void fetchOptions(""),
  { immediate: true },
);

onMounted(() => {
  document.addEventListener("mousedown", onDocumentMousedown);
  emitState();
});

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocumentMousedown);
  if (searchTimer) clearTimeout(searchTimer);
});

defineExpose({ focus: () => inputRef.value?.focus() });
</script>

<template>
  <div ref="wrapperRef" :class="[styles.outlinedField, showChevron ? styles.hasTrailing : '']">
    <input
      :id="fieldId"
      ref="inputRef"
      type="text"
      :value="inputText"
      :placeholder="placeholder || `Search ${label}`"
      :class="[styles.input, invalid ? styles.inputError : '']"
      :aria-invalid="invalid"
      :aria-describedby="describedBy"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="isOpen"
      :aria-controls="isOpen ? listId : undefined"
      :aria-activedescendant="isOpen && highlightIndex >= 0 ? optionId(highlightIndex) : undefined"
      @focus="onFocus"
      @input="onInput(($event.target as HTMLInputElement).value)"
      @keydown="onKeydown"
    />
    <FieldLabel :for="fieldId" :label="label" :required="required" />
    <span v-if="showChevron" :class="styles.trailing" aria-hidden="true">
      <span :class="[styles.chevron, isOpen ? styles.chevronOpen : '']" />
    </span>
    <ul v-if="isOpen" :id="listId" :class="styles.typeaheadDropdown" role="listbox" :aria-label="label">
      <li v-if="loading" :class="styles.typeaheadMessage">Loading...</li>
      <li v-else-if="options.length === 0" :class="styles.typeaheadMessage">No results</li>
      <template v-else>
        <li
          v-for="(option, index) in options"
          :id="optionId(index)"
          :key="option.value"
          role="option"
          :aria-selected="index === highlightIndex"
          :class="[
            styles.typeaheadOption,
            index === highlightIndex ? styles.typeaheadOptionHighlighted : '',
            isPicked(option) ? styles.typeaheadOptionPicked : '',
          ]"
          @mousedown.prevent="select(option)"
          @mouseenter="highlightIndex = index"
        >
          {{ formatTypeaheadOption(option) }}
        </li>
      </template>
    </ul>
  </div>
</template>
