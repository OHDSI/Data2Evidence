<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { D2eTextField } from "@d2e/ui";
import { ICON_DATABASE_OUTLINE } from "./icons";

const MIN_WIDTH = 208;

const props = defineProps<{ sourceName: string }>();

const field = ref<{ $el?: HTMLElement } | null>(null);
const measuredWidth = ref<number | null>(null);

function measure() {
  const root = field.value?.$el;
  const input = root?.querySelector?.("input");
  if (!root || !input) return;
  const style = getComputedStyle(input);
  const sizer = document.createElement("span");
  sizer.textContent = props.sourceName;
  Object.assign(sizer.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre",
    font: style.font,
    letterSpacing: style.letterSpacing,
  });
  root.appendChild(sizer);
  const textWidth = sizer.getBoundingClientRect().width;
  sizer.remove();
  const contentWidth = input.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
  const frameWidth = root.getBoundingClientRect().width - contentWidth;
  measuredWidth.value = textWidth > 0 && frameWidth > 0 ? Math.ceil(frameWidth + textWidth + 2) : null;
}

const remeasure = () => nextTick(measure);

onMounted(() => {
  remeasure();
  document.fonts?.ready.then(remeasure);
});
watch(() => props.sourceName, remeasure);

const width = computed(() =>
  measuredWidth.value === null
    ? `max(${MIN_WIDTH}px, calc(${props.sourceName.length}ch + 72px))`
    : `${Math.max(MIN_WIDTH, measuredWidth.value)}px`,
);
</script>

<template>
  <D2eTextField
    ref="field"
    :style="{ width }"
    label="Data source"
    :model-value="sourceName"
    :prepend-inner-icon="ICON_DATABASE_OUTLINE"
    readonly
    persistent-placeholder
    :hide-details="true"
  />
</template>
