<script setup lang="ts">
import { computed } from 'vue';
import { renderMarkdown } from '../utils/markdown';

const props = defineProps<{ content: string }>();

const html = computed(() => renderMarkdown(props.content));
</script>

<template>
  <div class="dq-description" data-testid="dq-description" v-html="html" />
</template>

<style scoped>
.dq-description {
  min-width: 0;
  font-family: var(--d2e-font-family);
  font-size: 16px;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: 0;
  color: var(--dq-text);
  overflow-wrap: anywhere;
}

.dq-description :deep(:is(p, ul, ol, blockquote, pre, table, hr, h1, h2, h3, h4, h5, h6)) {
  margin: 0 0 var(--dq-space-s);
}

.dq-description :deep(:is(h1, h2, h3, h4, h5, h6)) {
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: 0;
}

.dq-description :deep(h1) {
  font-size: 24px;
}

.dq-description :deep(h2) {
  font-size: 20px;
}

.dq-description :deep(h3) {
  font-size: 18px;
}

.dq-description :deep(:is(h4, h5, h6)) {
  font-size: 16px;
}

.dq-description :deep(strong) {
  font-weight: 600;
}

.dq-description :deep(em) {
  font-style: italic;
}

.dq-description :deep(:is(ul, ol)) {
  display: block;
  padding-left: var(--dq-space-m);
}

.dq-description :deep(ul) {
  list-style: disc;
}

.dq-description :deep(ol) {
  list-style: decimal;
}

.dq-description :deep(li) {
  display: list-item;
}

.dq-description :deep(li > :is(ul, ol)),
.dq-description :deep(li > p:last-child) {
  margin-bottom: 0;
}

.dq-description :deep(.dq-task) {
  list-style: none;
}

.dq-description :deep(.dq-task input) {
  appearance: auto;
  width: 16px;
  height: 16px;
  margin: 0 var(--dq-space-xs) 0 calc(-1 * var(--dq-space-m));
  vertical-align: middle;
}

.dq-description :deep(blockquote) {
  padding-left: var(--dq-space-s);
  border-left: 4px solid var(--dq-border);
  color: var(--dq-text-muted);
}

.dq-description :deep(a) {
  color: var(--dq-primary);
  text-decoration: underline;
}

.dq-description :deep(img) {
  max-width: 100%;
  height: auto;
}

.dq-description :deep(code) {
  padding: 0 4px;
  background: var(--dq-surface-subtle);
  border-radius: var(--dq-radius-xs);
  font-family: monospace;
}

.dq-description :deep(pre) {
  padding: var(--dq-space-s);
  overflow-x: auto;
  background: var(--dq-surface-subtle);
  border-radius: var(--dq-radius-sm);
}

.dq-description :deep(pre code) {
  padding: 0;
}

.dq-description :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
}

.dq-description :deep(:is(th, td)) {
  padding: var(--dq-space-xs) var(--dq-space-xs-s);
  border: 1px solid var(--dq-border);
}

.dq-description :deep(hr) {
  border: 0;
  border-top: 1px solid var(--dq-border);
}

.dq-description > :deep(:last-child),
.dq-description :deep(blockquote > :last-child) {
  margin-bottom: 0;
}
</style>
