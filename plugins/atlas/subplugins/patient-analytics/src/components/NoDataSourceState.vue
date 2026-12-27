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
          <D2eButton
            v-if="isAtlasHosted"
            variant="secondary"
            data-testid="pa-browse-data-sources"
            @click="browseDataSources"
          >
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
// The same check as ExplorationsPage.vue
const isAtlasHosted = import.meta.env.VITE_ATLAS_HOSTED === 'true'
</script>

<style scoped lang="scss">
@use '../styles/page-shell' as *;

.no-data-source {
  @include page-shell;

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
