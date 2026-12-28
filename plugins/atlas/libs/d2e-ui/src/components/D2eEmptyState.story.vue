<script setup lang="ts">
import D2eEmptyState from "./D2eEmptyState.vue";
import D2eButton from "./D2eButton.vue";
</script>

<template>
  <Story title="D2eEmptyState" group="components">
    <Variant title="default illustration">
      <D2eEmptyState
        title="No content yet"
        description="The administrator has not added this text."
      />
    </Variant>

    <Variant title="sizes">
      <div style="display: flex; gap: 48px; align-items: flex-start">
        <D2eEmptyState size="s" description="Small" />
        <D2eEmptyState size="m" description="Medium" />
        <D2eEmptyState size="l" description="Large" />
      </div>
    </Variant>

    <Variant title="mdi icon and action">
      <D2eEmptyState
        icon="mdi-file-document-outline"
        title="Nothing here"
        description="Add an item to get started."
      >
        <template #action>
          <D2eButton variant="secondary">Add item</D2eButton>
        </template>
      </D2eEmptyState>
    </Variant>
  </Story>
</template>
