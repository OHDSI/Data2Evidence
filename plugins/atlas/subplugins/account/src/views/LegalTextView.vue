<template>
  <D2ePageHeader class="account-section__header" :eyebrow="TEXT.legalTexts" :title="TEXT.legal[section].label" />
  <!-- eslint-disable-next-line vue/no-v-html -- markdown-it runs with html disabled -->
  <div v-if="html" class="legal-text" v-html="html" />
  <div v-else class="legal-text legal-text--empty">
    <D2eEmptyState class="legal-text__empty" :description="TEXT.legal[section].empty" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import MarkdownIt from 'markdown-it'
import { D2eEmptyState, D2ePageHeader } from '@d2e/ui'
import type { LegalSection } from '../utils/routes'
import { TEXT } from '../utils/text'

const props = defineProps<{
  section: LegalSection
  content: string
}>()

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true })

const html = computed(() => (props.content.trim() ? markdown.render(props.content) : ''))
</script>

<style scoped lang="scss">
.legal-text {
  flex: 1 1 0;
  min-height: 0;
  padding: var(--d2e-spacing-xs-s) var(--d2e-spacing-m);
  border-bottom: 1px solid var(--d2e-color-neutral-lighter);
  overflow: auto;
  font-size: 14px;
  font-weight: 400;
  line-height: 1.425;
  letter-spacing: 0.25px;
  color: var(--d2e-color-neutral-black);
  overflow-wrap: anywhere;

  // Atlas3's reset strips the browser's default block margins.
  :deep(p),
  :deep(ul),
  :deep(ol) {
    margin: 0 0 var(--d2e-spacing-s);
  }

  :deep(ul),
  :deep(ol) {
    padding-left: var(--d2e-spacing-m);
  }

  :deep(h1),
  :deep(h2),
  :deep(h3),
  :deep(h4) {
    margin: var(--d2e-spacing-m) 0 var(--d2e-spacing-xs);
  }

  > :deep(:first-child) {
    margin-top: 0;
  }

  > :deep(:last-child) {
    margin-bottom: 0;
  }

  &--empty {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  &__empty {
    width: 263px;
  }
}
</style>
