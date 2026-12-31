<script setup lang="ts">
import { ref } from "vue";
import D2eDataSourceSelect from "./D2eDataSourceSelect.vue";
import type { D2eSelectItem } from "./selectSizes";

const items: D2eSelectItem[] = [
  { label: "Demo dataset", value: "demo" },
  { label: "Demo Dataset 24Sept 2026", value: "ticket" },
  {
    label: "Demo Dataset 24Sept 2026 with a very long name for the selector",
    value: "long",
  },
];

const short = ref<string | null>("demo");
const ticket = ref<string | null>("ticket");
const long = ref<string | null>("long");
const empty = ref<string | null>(null);
const failed = ref<string | null>("ticket");
const small = ref<string | null>("ticket");
const medium = ref<string | null>("ticket");
const narrow = ref<string | null>("ticket");
</script>

<template>
  <Story title="D2eDataSourceSelect" group="components">
    <Variant title="name from the ticket">
      <D2eDataSourceSelect v-model="ticket" :items="items" />
    </Variant>

    <Variant title="short name">
      <D2eDataSourceSelect v-model="short" :items="items" />
    </Variant>

    <Variant title="long name, tooltip on hover">
      <div style="padding-top: 64px">
        <D2eDataSourceSelect v-model="long" :items="items" />
      </div>
    </Variant>

    <Variant title="placeholder, no value">
      <D2eDataSourceSelect
        v-model="empty"
        :items="items"
        placeholder="Select a data source"
      />
    </Variant>

    <Variant title="read-only">
      <D2eDataSourceSelect model-value="ticket" :items="items" readonly />
    </Variant>

    <Variant title="no data sources available">
      <div style="display: flex; flex-wrap: wrap; gap: 16px">
        <D2eDataSourceSelect
          :model-value="null"
          :items="[]"
          placeholder="No data sources available"
          disabled
        />
        <D2eDataSourceSelect
          :model-value="null"
          :items="[]"
          size="md"
          placeholder="No data sources available"
          disabled
        />
      </div>
    </Variant>

    <Variant title="disabled">
      <D2eDataSourceSelect model-value="ticket" :items="items" disabled />
    </Variant>

    <Variant title="loading">
      <D2eDataSourceSelect
        :items="[]"
        placeholder="Loading data sources..."
        loading
        disabled
      />
    </Variant>

    <Variant title="error">
      <D2eDataSourceSelect
        v-model="failed"
        :items="items"
        error-messages="Couldn't load the data sources. Please try again later."
      />
    </Variant>

    <Variant title="sizes">
      <div style="display: flex; gap: 16px; align-items: flex-start">
        <D2eDataSourceSelect v-model="small" :items="items" size="sm" />
        <D2eDataSourceSelect v-model="medium" :items="items" size="md" />
      </div>
    </Variant>

    <Variant title="narrow screen">
      <div style="width: 200px; padding-top: 64px">
        <D2eDataSourceSelect v-model="narrow" :items="items" />
      </div>
    </Variant>
  </Story>
</template>
