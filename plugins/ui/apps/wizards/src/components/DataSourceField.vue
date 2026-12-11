<script setup lang="ts">
import { computed } from "vue";
import { D2eSelect } from "@d2e/ui";
import { ICON_DATABASE_OUTLINE, ICON_MENU_DOWN } from "./icons";

const props = defineProps<{ sourceName: string }>();
const items = computed(() => [{ value: props.sourceName, label: props.sourceName }]);
</script>

<template>
  <D2eSelect
    label="Data source"
    aria-label="Data source"
    :items="items"
    :model-value="sourceName"
    :prepend-icon="ICON_DATABASE_OUTLINE"
    :menu-icon="ICON_MENU_DOWN"
    readonly
    persistent-placeholder
    hide-details
  />
</template>
