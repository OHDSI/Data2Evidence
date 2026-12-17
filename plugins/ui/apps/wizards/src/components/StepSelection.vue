<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { storeToRefs } from "pinia";
import { D2eSearchField, D2eSelect, D2eViewToggle, type D2eViewToggleOption } from "@d2e/ui";
import { getWizardDefinitions, isWizardVisibleOnSurface } from "../config/wizardDefinitions";
import {
  listAtlasSources,
  publishAtlasSourceSelection,
  resolveAtlasSourceKey,
  type AtlasSource,
} from "../api/atlasSourceApi";
import type { WizardDefinition } from "../types/wizard";
import { filterWizards } from "../utils/wizardSearch";
import { sortByLabel } from "../utils/sortByLabel";
import { usePortalPropsStore } from "../stores/portalProps";
import { useWizardStore } from "../stores/wizard";
import { ICON_DATABASE_OUTLINE, ICON_GRID_VIEW, ICON_LIST_VIEW, ICON_MAGNIFY, ICON_MENU_DOWN } from "./icons";

type ViewMode = "tiles" | "list";

const VIEW_OPTIONS: D2eViewToggleOption[] = [
  { value: "tiles", label: "Grid view", icon: ICON_GRID_VIEW },
  { value: "list", label: "List view", icon: ICON_LIST_VIEW },
];

const { props: portalProps } = storeToRefs(usePortalPropsStore());
const wizardStore = useWizardStore();

const isAtlas = computed(() => portalProps.value.isAtlas === true);
const datasetId = computed(() => portalProps.value.datasetId);

const wizards = shallowRef<WizardDefinition[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const searchQuery = ref("");
const viewMode = ref<ViewMode>("tiles");
const filteredWizards = computed(() => filterWizards(wizards.value, searchQuery.value));

const sources = shallowRef<AtlasSource[]>([]);
const sourcesLoading = ref(isAtlas.value);
const sourcesError = ref<string | null>(null);

const sourceItems = computed(() =>
  sortByLabel(sources.value.map((source) => ({ value: source.sourceKey, label: source.sourceName }))),
);
const selectedSourceKey = computed(() =>
  sourceItems.value.some((item) => item.value === datasetId.value) ? datasetId.value : null,
);
const sourcePlaceholder = computed(() => {
  if (sourcesLoading.value) return "Loading data sources...";
  return sources.value.length > 0 ? "Select a data source" : "No data sources available";
});

function selectSource(sourceKey: string | string[] | null) {
  if (typeof sourceKey !== "string" || !sourceKey || sourceKey === datasetId.value) return;
  publishAtlasSourceSelection(portalProps.value.appId, sourceKey);
}

// Load the Atlas data sources. A newer run makes an older response stale.
watch(
  [() => portalProps.value.getToken, isAtlas],
  ([getToken, atlas], _old, onCleanup) => {
    if (!atlas) return;

    let active = true;
    onCleanup(() => {
      active = false;
    });
    sourcesLoading.value = true;
    sourcesError.value = null;

    listAtlasSources(getToken)
      .then((available) => {
        if (active) sources.value = available;
      })
      .catch((sourceError) => {
        if (!active) return;
        console.error("[Wizards] Failed to load Atlas data sources:", sourceError);
        sourcesError.value = "Unable to load data sources";
      })
      .finally(() => {
        if (active) sourcesLoading.value = false;
      });
  },
  { immediate: true },
);

// Once the sources are known, fall back to the first one when the current
// dataset is missing or not among them.
watch([datasetId, isAtlas, sources, sourcesLoading], ([currentId, atlas, available, pending]) => {
  if (!atlas || pending) return;
  const sourceKey = resolveAtlasSourceKey(available, currentId);
  if (sourceKey && sourceKey !== currentId) selectSource(sourceKey);
});

let loadRequest = 0;

async function loadWizards() {
  const request = ++loadRequest;

  if (isAtlas.value && !datasetId.value) {
    wizards.value = [];
    loading.value = false;
    return;
  }

  loading.value = true;
  error.value = null;
  try {
    const definitions = await getWizardDefinitions(datasetId.value);
    if (request !== loadRequest) return;
    wizards.value = definitions.filter((wizard) => isWizardVisibleOnSurface(wizard, "wizardApp"));
  } catch (err) {
    if (request !== loadRequest) return;
    console.error("[Wizards] Failed to load wizard definitions:", err);
    error.value = err instanceof Error ? err.message : "Failed to load wizards";
  } finally {
    if (request === loadRequest) loading.value = false;
  }
}

watch([datasetId, isAtlas], loadWizards, { immediate: true });

async function handleWizardSelect(wizardId: string) {
  try {
    await wizardStore.selectWizard(wizardId);
  } catch {
    error.value = "Failed to load wizard. Please try again.";
  }
}
</script>

<template>
  <div :class="[$style.container, { [$style.atlasContainer]: isAtlas }]">
    <p v-if="isAtlas" :class="$style.atlasIntro">
      We've prepared a set of pre-built scenarios to jumpstart your analysis.
      <strong>Select an analysis type below to generate results, no coding needed.</strong>
    </p>
    <div v-else :class="$style.header">
      <h2>Getting started</h2>
      <p :class="$style.subtitle">We've built some pre-configured scenarios to get you started</p>
    </div>

    <div :class="$style.toolbar">
      <!-- type="search" makes it a search box for screen readers, as in the React wizard. -->
      <D2eSearchField
        v-model="searchQuery"
        :class="$style.search"
        type="search"
        aria-label="Search wizards"
        :prepend-inner-icon="ICON_MAGNIFY"
      />
      <div :class="$style.toolbarActions">
        <D2eViewToggle v-model="viewMode" :options="VIEW_OPTIONS" label="Wizard view" />
        <div v-if="isAtlas" :class="$style.sourceField">
          <D2eSelect
            label="Data source"
            aria-label="Data source"
            :items="sourceItems"
            :model-value="selectedSourceKey"
            :placeholder="sourcePlaceholder"
            :disabled="sourcesLoading || sources.length === 0"
            :prepend-icon="ICON_DATABASE_OUTLINE"
            :menu-icon="ICON_MENU_DOWN"
            persistent-placeholder
            hide-details
            @update:model-value="selectSource"
          />
          <span v-if="sourcesError" :class="$style.sourceError" data-testid="source-error">{{ sourcesError }}</span>
        </div>
      </div>
    </div>

    <div v-if="loading" :class="$style.grid">
      <div :class="$style.status" role="status">Loading wizards...</div>
    </div>

    <template v-else-if="error">
      <div :class="[$style.status, $style.error]" role="alert">Error: {{ error }}</div>
      <div :class="$style.retry">
        <button type="button" :class="$style.retryButton" @click="loadWizards">Retry</button>
      </div>
    </template>

    <div v-else-if="wizards.length === 0" :class="$style.status">
      {{ isAtlas && !datasetId ? "Select a data source to view wizards" : "No wizards available" }}
    </div>

    <div v-else-if="filteredWizards.length === 0" :class="$style.status">No wizards match your search</div>

    <div v-else-if="viewMode === 'list'" :class="$style.list" data-testid="wizard-list">
      <div :class="$style.listHeader" aria-hidden="true">
        <span>Name</span>
        <span>Descriptions</span>
      </div>
      <button
        v-for="wizard in filteredWizards"
        :key="wizard.id"
        type="button"
        :class="$style.listRow"
        data-testid="wizard-list-row"
        :aria-label="`Select ${wizard.name} wizard`"
        @click="handleWizardSelect(wizard.id)"
      >
        <span :class="$style.listName">{{ wizard.name }}</span>
        <span :class="$style.listDescription">{{ wizard.description }}</span>
      </button>
    </div>

    <div v-else :class="$style.grid" data-testid="wizard-grid">
      <div
        v-for="wizard in filteredWizards"
        :key="wizard.id"
        :class="$style.card"
        data-testid="wizard-card"
        role="button"
        tabindex="0"
        :aria-label="`Select ${wizard.name} wizard`"
        @click="handleWizardSelect(wizard.id)"
        @keydown.enter.prevent="handleWizardSelect(wizard.id)"
        @keydown.space.prevent="handleWizardSelect(wizard.id)"
      >
        <h3 :class="$style.cardTitle">{{ wizard.name }}</h3>
        <p :class="$style.cardDescription">{{ wizard.description }}</p>
      </div>
    </div>
  </div>
</template>

<!--
  A CSS module, not scoped styles: scoped styles keep plain class names, which
  global rules from other portal apps also match (vue-mri-ui-lib's bs-card.vue
  sets `.card` and `.card-title` page-wide). Module class names are hashed.
-->
<style module>
.container {
  padding: 20px;
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  box-sizing: border-box;
}

.atlasContainer {
  max-width: none;
  margin: 0;
  padding: 0;
}

.header {
  margin-top: 20px;
  margin-bottom: 24px;
}

.header h2 {
  margin: 0 0 24px 0;
  font-size: 24px;
}

.subtitle {
  margin: 0;
  color: #666;
}

.atlasIntro {
  margin: 0 0 20px;
  color: #222;
  font-size: 16px;
  line-height: 1.5;
}

.toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 20px;
}

/* The bundle leaves out Vuetify's global reset (it would restyle the host page),
   so remove the browser's default input border inside the Vuetify fields. */
.toolbar input {
  border: 0;
  outline: 0;
  background: transparent;
}

.search {
  flex: 1 1 480px;
  max-width: 560px;
}

.toolbarActions {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.sourceField {
  display: flex;
  flex-direction: column;
  gap: 6px;
  /* Wide enough for "No data sources available"; at 208px it was cut off. */
  min-width: 272px;
}

/* The label in the form fields' grey (D2eSelect's own is lighter); focus and error keep theirs. */
.sourceField :global(.d2e-select.v-input .v-field:not(.v-field--focused):not(.v-field--error) .v-field-label) {
  color: var(--d2e-color-text-secondary, rgba(0, 0, 0, 0.6));
  opacity: 1;
}

/*
 * With no data sources the picker is disabled, but "No data sources available" stays readable, as in
 * the React wizard: upright grey text in a normal border, not the faded 38% disabled field.
 */
.sourceField :global(.d2e-select.v-input--disabled .v-field) {
  opacity: 1;
}

.sourceField :global(.d2e-select.v-input--disabled .v-field input::placeholder) {
  color: var(--d2e-color-text-secondary, rgba(0, 0, 0, 0.6));
  font-style: normal;
  opacity: 1;
}

/*
 * Toolbar sizes as before the Vue port (#3678): the search box and view toggle
 * are 48px high, matching the data source select beside them, and the toggle
 * is two 50px buttons with a 4px radius. The design-system components default
 * to 40px and 100x44 with an 8px radius. The `.toolbar` prefix outranks their
 * scoped rules.
 */
.toolbar .search:global(.d2e-search-field) :global(.v-field__input) {
  min-height: 48px;
}

.toolbar .toolbarActions :global(.d2e-view-toggle) {
  width: 102px;
  height: 48px;
  border-radius: var(--d2e-radius-sm, 4px);
}

.sourceError {
  color: #c00;
  font-size: 13px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 16px;
}

.list {
  width: 100%;
}

.listHeader,
.listRow {
  display: grid;
  grid-template-columns: minmax(220px, 320px) minmax(0, 1fr);
  column-gap: 24px;
  align-items: center;
}

.listHeader {
  min-height: 40px;
  padding: 0 10px;
  border-bottom: 1px solid #ddd;
  color: #555;
  font-weight: 600;
  box-sizing: border-box;
}

.listRow {
  width: 100%;
  min-height: 70px;
  padding: 12px 10px;
  border: 0;
  border-bottom: 1px solid #ddd;
  background: #fff;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.listRow:hover {
  background: #faf8f8;
}

.listRow:focus-visible {
  outline: 2px solid #000080;
  outline-offset: -2px;
}

.listName {
  color: #000080;
  font-weight: 600;
}

.listDescription {
  line-height: 1.45;
}

.card {
  border: 1px solid #ddd;
  border-radius: 4px;
  padding: 16px;
  cursor: pointer;
  transition: all 0.2s ease;
  background: #fff;
  min-height: 250px;
}

.card:hover {
  border-color: #0066cc;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.card:focus {
  outline: 2px solid #0066cc;
  outline-offset: 2px;
}

.cardTitle {
  margin: 0 0 20px 0;
}

.cardDescription {
  margin: 0;
  color: #666;
  line-height: 1.4;
}

.atlasContainer .grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}

.atlasContainer .card {
  min-height: 250px;
  padding: 28px;
  border-color: #efebed;
  border-radius: 16px;
  background: #faf8f8;
  box-shadow: none;
}

.atlasContainer .card:hover {
  border-color: #aeb4df;
  box-shadow: 0 2px 8px rgba(0, 0, 128, 0.08);
}

.atlasContainer .cardTitle {
  color: #000080;
  font-size: 20px;
  font-weight: 600;
}

.atlasContainer .cardDescription {
  color: #626262;
  font-size: 17px;
  line-height: 1.55;
}

.atlasContainer .listHeader {
  min-height: 48px;
  padding: 0 8px;
}

.atlasContainer .listRow {
  min-height: 72px;
  padding: 14px 8px;
}

.status {
  padding: 40px;
  text-align: center;
  color: #666;
  grid-column: 1 / -1;
}

.error {
  color: #c00;
}

.retry {
  margin-top: 1rem;
  text-align: center;
}

.retryButton {
  padding: 0.5rem 1rem;
  background: #0066cc;
  color: #fff;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
  transition: background-color 0.2s ease;
}

.retryButton:hover {
  background: #0052a3;
}

.retryButton:focus {
  outline: 2px solid #0066cc;
  outline-offset: 2px;
}

@media (max-width: 800px) {
  .toolbar {
    flex-direction: column;
  }

  .search {
    flex-basis: auto;
    width: 100%;
    max-width: none;
  }

  .toolbarActions {
    justify-content: space-between;
    width: 100%;
  }

  .listHeader,
  .listRow {
    grid-template-columns: 1fr;
    row-gap: 8px;
  }

  .listHeader span:last-child {
    display: none;
  }
}

@media (max-width: 1100px) {
  .atlasContainer .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 700px) {
  .atlasContainer {
    padding-inline: 20px;
  }

  .atlasContainer .grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<!-- Styles for Atlas's own tab rail, so they cannot be scoped to this component. -->
<style>
/* Atlas currently appends analysis plugin tabs after its built-in tabs. */
.analysis-hub__tabs-rail {
  border-bottom-color: #ddd;
}

.analysis-hub__tabs-rail .v-tabs {
  height: 52px;
}

.analysis-hub__tabs-rail .v-tab[value="plugin:wizards:wizards"] {
  order: -1;
}

.analysis-hub__tabs-rail .v-tab--selected .v-tab__slider {
  height: 4px;
  background: #000080;
}

/* Keep transitions aligned with the Wizard tab's visual first position. */
.analysis-hub
  .v-window__container:has(.v-window-x-reverse-transition-leave-active .plugin-parcel-outlet)
  .v-window-x-reverse-transition-enter-active {
  animation: atlasWizardEnterFromRight 300ms cubic-bezier(0.25, 0.8, 0.5, 1);
}

.analysis-hub .v-window-x-reverse-transition-leave-to:has(.plugin-parcel-outlet) {
  transform: translateX(-100%);
}

.analysis-hub .v-window-x-transition-enter-from:has(.plugin-parcel-outlet) {
  transform: translateX(-100%);
}

.analysis-hub
  .v-window__container:has(.v-window-x-transition-enter-active .plugin-parcel-outlet)
  .v-window-x-transition-leave-to {
  transform: translateX(100%);
}

@keyframes atlasWizardEnterFromRight {
  from {
    transform: translateX(100%);
  }

  to {
    transform: translateX(0);
  }
}
</style>
