<template>
  <nav class="d2e-side-menu" :aria-label="ariaLabel">
    <div v-if="title || $slots.title" class="d2e-side-menu__title">
      <slot name="title">{{ title }}</slot>
    </div>
    <div class="d2e-side-menu__sections">
      <div
        v-for="(section, index) in sections"
        :key="index"
        class="d2e-side-menu__section"
      >
        <div v-if="section.label" class="d2e-side-menu__label">
          {{ section.label }}
        </div>
        <ul class="d2e-side-menu__list">
          <li
            v-for="item in section.items"
            :key="item.value"
            class="d2e-side-menu__row"
          >
            <button
              type="button"
              :class="[
                'd2e-side-menu__item',
                { 'd2e-side-menu__item--selected': item.value === modelValue },
              ]"
              :aria-current="item.value === modelValue ? 'page' : undefined"
              @click="emit('update:modelValue', item.value)"
            >
              <v-icon
                v-if="item.icon"
                class="d2e-side-menu__icon"
                :icon="item.icon"
                :size="SIDE_MENU_ICON_SIZE"
              />
              <span class="d2e-side-menu__text">{{ item.label }}</span>
            </button>
          </li>
        </ul>
      </div>
    </div>
    <div v-if="$slots.footer" class="d2e-side-menu__footer">
      <slot name="footer" />
    </div>
  </nav>
</template>

<script setup lang="ts">
import { VIcon } from "vuetify/components";
import { SIDE_MENU_ICON_SIZE } from "./sideMenu";
import type { D2eSideMenuSection } from "./sideMenu";

interface Props {
  sections: D2eSideMenuSection[];
  modelValue?: string;
  title?: string;
  ariaLabel?: string;
}

withDefaults(defineProps<Props>(), {
  modelValue: undefined,
  title: undefined,
  ariaLabel: undefined,
});

const emit = defineEmits<{ "update:modelValue": [value: string] }>();
</script>

<style scoped lang="scss">
// Figma "Menu | Settings".
.d2e-side-menu {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 240px;
  height: 100%;
  padding-bottom: var(--d2e-spacing-xs);
  font-family: var(--d2e-font-family);

  &__title {
    padding: var(--d2e-spacing-s);
    border-bottom: 1px solid var(--d2e-color-neutral-lighter);
    font-size: 13px;
    font-weight: 500;
    line-height: 1.23;
    color: var(--d2e-color-neutral-black);
  }

  &__sections {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
  }

  &__label {
    display: flex;
    align-items: center;
    height: 40px;
    padding: 0 var(--d2e-spacing-m);
    font-size: 10px;
    font-weight: 700;
    line-height: 2.2;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: var(--d2e-color-neutral-black);
  }

  &__list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  &__row {
    display: flex;
    height: 36px;
    padding: 0 var(--d2e-spacing-s);
  }

  &__item {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--d2e-spacing-s);
    min-width: 0;
    margin: 0;
    padding: 0 var(--d2e-spacing-xs);
    border: 0;
    border-radius: var(--d2e-radius-md);
    background: transparent;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.5;
    text-align: left;
    color: var(--d2e-color-neutral);

    &:hover {
      background: rgba(0, 0, 128, 0.04);
    }

    &:focus-visible {
      outline: 1px dashed var(--d2e-color-primary);
      outline-offset: -2px;
    }

    &--selected,
    &--selected:hover {
      background: var(--d2e-color-primary-xtra-lightest);
      font-weight: 700;
      color: var(--d2e-color-primary);
    }
  }

  &__icon {
    flex-shrink: 0;
  }

  &__text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__footer {
    flex-shrink: 0;
  }
}
</style>
