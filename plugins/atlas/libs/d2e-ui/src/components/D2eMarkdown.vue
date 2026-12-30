<template>
  <div class="d2e-markdown" :class="`d2e-markdown--${size}`" v-html="html" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { renderMarkdown, type D2eMarkdownSize } from "./markdown";

interface Props {
  content: string;
  size?: D2eMarkdownSize;
  breaks?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  size: "medium",
  breaks: true,
});

const html = computed(() => renderMarkdown(props.content, props.breaks));
</script>

<style scoped lang="scss">
.d2e-markdown {
  min-width: 0;
  font-family: var(--d2e-font-family);
  font-size: 16px;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: 0;
  color: var(--d2e-color-neutral-black);
  overflow-wrap: anywhere;

  &--small {
    font-size: 14px;
  }

  &--large {
    font-size: 18px;
  }

  :deep(:is(p, ul, ol, blockquote, pre, table, hr, h1, h2, h3, h4, h5, h6)) {
    margin: 0 0 1rem;
  }

  :deep(:is(h1, h2, h3, h4, h5, h6)) {
    font-size: 1em;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: 0;
  }

  :deep(h1) {
    font-size: 1.5em;
  }

  :deep(h2) {
    font-size: 1.25em;
  }

  :deep(h3) {
    font-size: 1.125em;
  }

  :deep(strong) {
    font-weight: 600;
  }

  :deep(:is(ul, ol)) {
    display: block;
    padding-left: 1.5em;
  }

  :deep(ul) {
    list-style: disc;
  }

  :deep(ol) {
    list-style: decimal;
  }

  :deep(li) {
    display: list-item;
  }

  :deep(li > :is(ul, ol)),
  :deep(li > p:last-child) {
    margin-bottom: 0;
  }

  :deep(.d2e-markdown__task) {
    list-style: none;
  }

  :deep(.d2e-markdown__task input) {
    appearance: auto;
    width: 1em;
    height: 1em;
    margin: 0 0.5em 0 -1.5em;
    vertical-align: middle;
  }

  :deep(blockquote) {
    padding-left: var(--d2e-spacing-s);
    border-left: 4px solid var(--d2e-color-neutral-lighter);
    color: var(--d2e-color-neutral);
  }

  :deep(a) {
    color: var(--d2e-color-primary);
    text-decoration: underline;
  }

  :deep(img) {
    max-width: 100%;
    height: auto;
  }

  :deep(em) {
    font-style: italic;
  }

  :deep(code) {
    padding: 0 4px;
    font-family: monospace;
    font-size: 0.875em;
    color: inherit;
    background: var(--d2e-color-neutral-lightest);
    border-radius: var(--d2e-radius-sm);
  }

  :deep(pre) {
    padding: var(--d2e-spacing-s);
    overflow-x: auto;
    background: var(--d2e-color-neutral-lightest);
    border-radius: var(--d2e-radius-md);
  }

  :deep(pre code) {
    padding: 0;
    background: none;
  }

  :deep(table) {
    display: block;
    max-width: 100%;
    overflow-x: auto;
    border-collapse: collapse;
  }

  :deep(:is(th, td)) {
    padding: var(--d2e-spacing-xs) var(--d2e-spacing-xs-s);
    border: 1px solid var(--d2e-color-neutral-lighter);
  }

  :deep(th) {
    font-weight: 600;
    background: var(--d2e-color-neutral-xtra-lightest);
  }

  :deep(hr) {
    border: 0;
    border-top: 1px solid var(--d2e-color-neutral-lighter);
  }

  > :deep(:last-child),
  :deep(blockquote > :last-child) {
    margin-bottom: 0;
  }
}
</style>
