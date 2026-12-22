<template>
  <footer class="ds-footer">
    <span
      class="ds-footer__version text-body-1"
      data-testid="footer-version"
    >{{ PRODUCT_NAME }} {{ version }}</span>
    <nav class="ds-footer__links">
      <template
        v-for="(link, i) in visibleLinks"
        :key="i"
      >
        <span
          v-if="i > 0"
          class="ds-footer__sep"
          aria-hidden="true"
        >•</span>
        <a
          v-if="isSafeUrl(link.url)"
          :href="link.url"
          target="_blank"
          rel="noopener noreferrer"
          class="text-body-1"
          :data-testid="`footer-link-${i}`"
        >{{ link.text }}</a>
        <span
          v-else
          class="text-body-1"
          :data-testid="`footer-link-${i}`"
        >{{ link.text }}</span>
      </template>
    </nav>
  </footer>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { getPublicFooterLinks, type FooterLink } from '../api/systemPortal'

const PRODUCT_NAME = 'Data2Evidence'

const version = __D2E_VERSION__

const DEFAULT_LINKS: FooterLink[] = [
  { show: true, text: 'Documentation', url: 'https://data2evidence.org/docs/getting_started/' },
  { show: true, text: 'Slack', url: 'https://data2evidence.slack.com/ssb/redirect' },
  { show: true, text: 'GitHub', url: 'https://github.com/OHDSI/Data2Evidence' },
]

const links = ref<FooterLink[]>([])

const visibleLinks = computed(() => links.value.filter(link => link.show && link.text?.trim()))

function isSafeUrl(url: string | undefined): boolean {
  return !!url && /^https?:\/\/\S+$/i.test(url.trim())
}

onMounted(async () => {
  try {
    links.value = (await getPublicFooterLinks()) ?? DEFAULT_LINKS
  } catch {
    links.value = DEFAULT_LINKS
  }
})
</script>

<style scoped>
.ds-footer {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
  width: 100%;
  min-height: 56px;
  padding: 16px 32px;
  font-family: var(--ds-font-body);
  font-size: 14px;
  color: #595757;
}
.ds-footer__links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.ds-footer__sep {
  color: #acaba8;
  font-size: 18px;
  line-height: 1;
}
.ds-footer__links a {
  color: #595757;
  text-decoration: none;
}
.ds-footer__links a:hover {
  color: var(--ds-primary);
  text-decoration: underline;
}
</style>
