<template>
  <D2eDialog
    :model-value="modelValue"
    :title="TEXT.deleteDialog.title"
    :busy="deleting"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p class="delete-account">{{ TEXT.deleteDialog.confirm }}</p>
    <p v-if="error" class="delete-account__error" role="alert">{{ error }}</p>

    <template #actions>
      <D2eButton variant="secondary" block :disabled="deleting" @click="emit('update:modelValue', false)">
        {{ TEXT.deleteDialog.cancel }}
      </D2eButton>
      <D2eButton variant="danger" block :loading="deleting" @click="submit">
        {{ TEXT.deleteDialog.submit }}
      </D2eButton>
    </template>
  </D2eDialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { D2eButton, D2eDialog } from '@d2e/ui'
import { deleteMe } from '../api/account'
import { ApiError } from '../api/client'
import { TEXT } from '../utils/text'

const props = defineProps<{
  modelValue: boolean
  getToken: () => Promise<string | null>
}>()

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  deleted: []
}>()

const deleting = ref(false)
const error = ref<string | null>(null)

watch(
  () => props.modelValue,
  () => {
    deleting.value = false
    error.value = null
  },
)

async function submit(): Promise<void> {
  if (deleting.value) return
  deleting.value = true
  error.value = null
  try {
    await deleteMe(await props.getToken())
    // Stays busy: the page is signing out.
    emit('deleted')
  } catch (err) {
    error.value = (err instanceof ApiError && err.serverMessage) || TEXT.deleteDialog.failed
    deleting.value = false
  }
}
</script>

<style scoped lang="scss">
.delete-account {
  margin: 0;
  font-size: 16px;
  line-height: 1.5;
  color: var(--d2e-color-neutral-black);

  &__error {
    margin: var(--d2e-spacing-s) 0 0;
    font-size: 14px;
    color: var(--d2e-color-alarm);
  }
}
</style>
