<template>
  <div :class="['d2e-empty-state', `d2e-empty-state--${size}`]">
    <div class="d2e-empty-state__icon" :style="iconStyle">
      <slot name="icon">
        <v-icon v-if="icon" :icon="icon" :size="iconSize" />
        <svg
          v-else
          width="100%"
          height="100%"
          viewBox="0 0 90 90"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            fill-rule="evenodd"
            clip-rule="evenodd"
            fill="var(--d2e-color-neutral-lighter)"
            d="M52.5 3.75C54.5711 3.75 56.25 5.42893 56.25 7.5V26.25H75C77.0711 26.25 78.75 27.9289 78.75 30C78.75 32.0711 77.0711 33.75 75 33.75H52.5C50.4289 33.75 48.75 32.0711 48.75 30V7.5C48.75 5.42893 50.4289 3.75 52.5 3.75Z"
          />
          <path
            fill="var(--d2e-color-neutral-lighter)"
            d="M30 45C27.9289 45 26.25 46.6789 26.25 48.75C26.25 50.8211 27.9289 52.5 30 52.5H60C62.0711 52.5 63.75 50.8211 63.75 48.75C63.75 46.6789 62.0711 45 60 45H30Z"
          />
          <path
            fill="var(--d2e-color-neutral-lighter)"
            d="M26.25 63.75C26.25 61.6789 27.9289 60 30 60H60C62.0711 60 63.75 61.6789 63.75 63.75C63.75 65.8211 62.0711 67.5 60 67.5H30C27.9289 67.5 26.25 65.8211 26.25 63.75Z"
          />
          <path
            fill="var(--d2e-color-neutral-lighter)"
            d="M30 30C27.9289 30 26.25 31.6789 26.25 33.75C26.25 35.8211 27.9289 37.5 30 37.5H37.5C39.5711 37.5 41.25 35.8211 41.25 33.75C41.25 31.6789 39.5711 30 37.5 30H30Z"
          />
          <path
            fill-rule="evenodd"
            clip-rule="evenodd"
            fill="var(--d2e-color-neutral-lighter)"
            d="M22.5 3.75C19.5163 3.75 16.6548 4.93526 14.545 7.04505C12.4353 9.15483 11.25 12.0163 11.25 15V75C11.25 77.9837 12.4353 80.8452 14.545 82.955C16.6548 85.0647 19.5163 86.25 22.5 86.25H67.5C70.4837 86.25 73.3452 85.0647 75.455 82.955C77.5647 80.8452 78.75 77.9837 78.75 75V30C78.75 29.0054 78.3549 28.0516 77.6517 27.3484L55.1516 4.84835C54.4484 4.14509 53.4946 3.75 52.5 3.75H22.5ZM19.8483 12.3483C20.5516 11.6451 21.5054 11.25 22.5 11.25H50.9467L71.25 31.5533V75C71.25 75.9946 70.8549 76.9484 70.1516 77.6516C69.4484 78.3549 68.4946 78.75 67.5 78.75H22.5C21.5054 78.75 20.5516 78.3549 19.8483 77.6516C19.1451 76.9484 18.75 75.9946 18.75 75V15C18.75 14.0054 19.1451 13.0516 19.8483 12.3483Z"
          />
        </svg>
      </slot>
    </div>
    <div
      v-if="title || description || $slots.default"
      class="d2e-empty-state__text"
    >
      <p v-if="title" class="d2e-empty-state__title">{{ title }}</p>
      <p
        v-if="description || $slots.default"
        class="d2e-empty-state__description"
      >
        <slot>{{ description }}</slot>
      </p>
    </div>
    <div v-if="$slots.action" class="d2e-empty-state__action">
      <slot name="action" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { VIcon } from "vuetify/components";
import { EMPTY_STATE_ICON_SIZE } from "./emptyState";
import type { D2eEmptyStateSize } from "./emptyState";

interface Props {
  // mdi icon name; without it the design-system document illustration shows.
  icon?: string;
  title?: string;
  description?: string;
  size?: D2eEmptyStateSize;
}

const props = withDefaults(defineProps<Props>(), {
  icon: undefined,
  title: undefined,
  description: undefined,
  size: "m",
});

const iconSize = computed(() => EMPTY_STATE_ICON_SIZE[props.size]);
const iconStyle = computed(() => ({
  width: `${iconSize.value}px`,
  height: `${iconSize.value}px`,
}));
</script>

<style scoped lang="scss">
.d2e-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  font-family: var(--d2e-font-family);
  text-align: center;

  &--s {
    gap: 8px;
  }

  &__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    color: var(--d2e-color-neutral-light);
  }

  &__text {
    display: flex;
    flex-direction: column;
    gap: var(--d2e-spacing-xxs);
    color: var(--d2e-color-neutral);
  }

  &__title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.5;
  }

  &__description {
    margin: 0;
    font-size: 16px;
    font-weight: 400;
    line-height: 1.5;
    letter-spacing: 0.5px;
  }

  &--s &__description {
    font-size: 14px;
  }

  &__action {
    display: flex;
    align-items: center;
    justify-content: center;
  }
}
</style>
