<script setup lang="ts">
/**
 * The Atlas data source beside the wizard's title. The form cannot change it (it is chosen on the
 * wizard list), so, as in the React wizard, it is a read-only text box, with no dropdown arrow.
 */
import { computed } from "vue";
import { D2eTextField } from "@d2e/ui";
import { ICON_DATABASE_OUTLINE } from "./icons";

const props = defineProps<{ sourceName: string }>();

/**
 * As wide as the name, as in the React wizard, so "Data source unavailable" or a long source name is
 * not cut off: one `ch` per character, plus the icon and the field's padding.
 */
const width = computed(() => `calc(${props.sourceName.length}ch + 72px)`);
</script>

<template>
  <D2eTextField
    :style="{ width }"
    label="Data source"
    :model-value="sourceName"
    :prepend-inner-icon="ICON_DATABASE_OUTLINE"
    readonly
    persistent-placeholder
    :hide-details="true"
  />
</template>
