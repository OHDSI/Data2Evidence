<template>
  <div class="no-data-source" data-testid="pa-no-data-source">
    <div class="no-data-source__card">
      <D2ePageHeader
        class="no-data-source__header"
        :eyebrow="`D2E · ${getText('MRI_PA_EXPLORATIONS_TITLE')}`"
        :title="getText('MRI_PA_EXPLORATIONS_TITLE')"
        :subtitle="getText('MRI_PA_EXPLORATIONS_DESCRIPTION')"
      />
      <div class="no-data-source__status" role="status">
        <ExplorationEmptyState
          :title="getText('MRI_PA_NO_DATASOURCE_TITLE')"
          :body="getText('MRI_PA_NO_DATASOURCE_BODY')"
        >
          <D2eButton variant="secondary" data-testid="pa-browse-data-sources" @click="browseDataSources">
            {{ getText('MRI_PA_BROWSE_DATASOURCES') }}
          </D2eButton>
        </ExplorationEmptyState>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useStore } from 'vuex'
import { D2eButton, D2ePageHeader } from '@d2e/ui'
import ExplorationEmptyState from './ExplorationEmptyState.vue'
import { browseDataSources } from '../utils/browseDataSources'

const store = useStore()
const getText = (key: string): string => store.getters.getText(key)
</script>

<style scoped lang="scss">
.no-data-source {
  height: 100%;
  padding: 24px;
  background: var(--atlas-color-surface-variant, var(--d2e-color-neutral-xtra-lightest));
  font-family: var(--d2e-font-family);

  &__card {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    background: var(--d2e-color-white);
    border-radius: var(--d2e-radius-lg);
    box-shadow: var(--d2e-elevation-page);
  }

  &__header {
    padding: 24px;
    flex-shrink: 0;
  }

  &__status {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 48px 24px;
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    justify-content: safe center;
    color: var(--d2e-color-neutral);
  }
}
</style>
