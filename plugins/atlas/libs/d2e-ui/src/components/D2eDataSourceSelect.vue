<template>
  <div
    ref="root"
    class="d2e-data-source-select"
    :class="[
      { 'd2e-data-source-select--readonly': readonly },
      attrs.class as HTMLAttributes['class'],
    ]"
    :style="attrs.style as StyleValue"
  >
    <D2eSelect
      v-bind="fieldAttrs"
      :model-value="modelValue"
      :items="items"
      :label="label"
      :placeholder="placeholder"
      :size="size"
      :disabled="disabled"
      :readonly="readonly"
      :loading="loading"
      :error-messages="errorMessages"
      :hide-details="hideDetails"
      :prepend-icon="prependIcon"
      :menu-icon="readonly ? '' : menuIcon"
      persistent-placeholder
      @update:menu="menuOpen = $event"
      @update:model-value="$emit('update:modelValue', $event as string | null)"
    />
    <D2eTooltip
      activator="parent"
      :text="selectedLabel"
      :disabled="!truncated || menuOpen"
    />
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useAttrs,
  watch,
  type HTMLAttributes,
  type StyleValue,
} from "vue";
import D2eSelect from "./D2eSelect.vue";
import D2eTooltip from "./D2eTooltip.vue";
import type { D2eSelectItem, D2eSelectSize } from "./selectSizes";
import { isTruncated, measureTruncation } from "./truncation";

interface Props {
  modelValue?: string | null;
  items?: D2eSelectItem[];
  label?: string;
  placeholder?: string;
  size?: D2eSelectSize;
  disabled?: boolean;
  readonly?: boolean;
  loading?: boolean;
  errorMessages?: string | string[];
  hideDetails?: boolean | "auto";
  prependIcon?: string;
  menuIcon?: string;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: null,
  items: () => [],
  label: "Data source",
  placeholder: undefined,
  size: "sm",
  disabled: false,
  readonly: false,
  loading: false,
  errorMessages: undefined,
  hideDetails: "auto",
  prependIcon: "mdi-database-outline",
  menuIcon: "$dropdown",
});

defineEmits<{
  "update:modelValue": [value: string | null];
}>();

defineOptions({ inheritAttrs: false });

const attrs = useAttrs();
const fieldAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs;
  void _class;
  void _style;
  return rest;
});

const root = ref<HTMLElement | null>(null);
const menuOpen = ref(false);
const truncated = ref(false);
let observer: ResizeObserver | undefined;

const selectedLabel = computed(
  () => props.items.find((item) => item.value === props.modelValue)?.label ?? "",
);

function measure() {
  const text = root.value?.querySelector<HTMLElement>(
    ".v-select__selection-text",
  );
  truncated.value = text ? isTruncated(measureTruncation(text)) : false;
}

onMounted(() => {
  measure();
  void document.fonts?.ready.then(measure);
  if (typeof ResizeObserver !== "undefined" && root.value) {
    observer = new ResizeObserver(measure);
    observer.observe(root.value);
  }
});

watch([selectedLabel, () => props.size], () => nextTick(measure));

onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped lang="scss">
.d2e-data-source-select {
  flex: none;
  width: 280px;
  max-width: 100%;

  :deep(.d2e-select .v-field) {
    border-radius: var(--d2e-radius-sm);
    padding-inline: 10px;
  }

  :deep(.d2e-select .v-field__input > input) {
    align-self: center;
  }
}
</style>
