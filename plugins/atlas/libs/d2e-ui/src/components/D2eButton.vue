<template>
  <v-btn
    :class="['d2e-button', `d2e-button--${variant}`]"
    :variant="resolvedVariant.variant"
    :color="resolvedVariant.color"
    :size="resolvedSize"
    :loading="loading"
    :disabled="disabled"
    :block="block"
    :prepend-icon="prependIcon"
    :append-icon="appendIcon"
    :ripple="false"
    :style="sizeStyle"
  >
    <template v-if="$slots.prepend" #prepend>
      <slot name="prepend" />
    </template>
    <slot />
  </v-btn>
</template>

<script setup lang="ts">
import { BUTTON_SIZE_SPEC, VARIANT_MAP, SIZE_MAP } from "./buttonVariants";
import type { D2eButtonVariant, D2eButtonSize } from "./buttonVariants";
import { VBtn } from "vuetify/components";
import { computed } from "vue";

interface Props {
  variant?: D2eButtonVariant;
  size?: D2eButtonSize;
  loading?: boolean;
  disabled?: boolean;
  block?: boolean;
  // Figma `Sub category` = Icon front / Icon back. Do not use v-btn's `icon`
  // prop here: it makes the button icon-only and drops the label. For an
  // icon-only control use D2eIconButton.
  prependIcon?: string;
  appendIcon?: string;
}

const props = withDefaults(defineProps<Props>(), {
  variant: "primary",
  size: "md",
  loading: false,
  disabled: false,
  block: false,
  prependIcon: undefined,
  appendIcon: undefined,
});

const resolvedVariant = computed(() => VARIANT_MAP[props.variant]);
const resolvedSize = computed(() => SIZE_MAP[props.size]);
const sizeStyle = computed(() => ({
  "--v-btn-height": `${BUTTON_SIZE_SPEC[props.size].height}px`,
  fontSize: `${BUTTON_SIZE_SPEC[props.size].fontSize}px`,
}));
</script>

<style scoped lang="scss">
.d2e-button {
  border-radius: var(--d2e-radius-md);
  font-weight: var(--d2e-font-button-weight);
  line-height: var(--d2e-font-button-line-height);
  letter-spacing: var(--d2e-font-button-letter-spacing);
  text-transform: none;

  // Hover ~2.5% tint, pressed 10% fill with an 80% border.
  &--danger-outlined,
  &--positive-outlined {
    :deep(.v-btn__overlay) {
      opacity: 0;
    }
  }

  &--danger-outlined {
    &:hover {
      background: color-mix(in srgb, var(--d2e-color-alarm) 2.5%, white);
    }

    &:active {
      background: color-mix(in srgb, var(--d2e-color-alarm) 10%, white);
      border-color: color-mix(in srgb, var(--d2e-color-alarm) 80%, white);
    }
  }

  &--positive-outlined {
    &:hover {
      background: color-mix(in srgb, var(--d2e-color-success) 2.5%, white);
    }

    &:active {
      background: color-mix(in srgb, var(--d2e-color-success) 10%, white);
      border-color: color-mix(in srgb, var(--d2e-color-success) 80%, white);
    }
  }
}
</style>
