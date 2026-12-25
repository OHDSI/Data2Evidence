<template>
  <D2ePageHeader class="account-section__header" eyebrow="" :title="TEXT.accountDetails" />
  <dl class="account-details">
    <div class="account-details__field">
      <dt>{{ TEXT.name }}</dt>
      <dd>{{ username || '-' }}</dd>
    </div>
    <div class="account-details__field">
      <dt>{{ TEXT.email }}</dt>
      <dd>{{ email || '-' }}</dd>
    </div>
    <div class="account-details__field">
      <dt>{{ TEXT.password }}</dt>
      <dd class="account-details__password">
        <span>{{ MASKED_PASSWORD }}</span>
        <D2eIconButton
          class="account-details__edit"
          size="sm"
          icon="mdi-square-edit-outline"
          :ariaLabel="TEXT.changePassword"
          @click="passwordOpen = true"
        />
      </dd>
    </div>
  </dl>
  <div class="account-details__actions">
    <D2eButton variant="danger-outlined" @click="deleteOpen = true">{{ TEXT.deleteAccount }}</D2eButton>
  </div>

  <ChangePasswordDialog v-model="passwordOpen" :get-token="getToken" @updated="emit('passwordUpdated')" />
  <DeleteAccountDialog v-model="deleteOpen" :get-token="getToken" @deleted="emit('accountDeleted')" />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { D2eButton, D2eIconButton, D2ePageHeader } from '@d2e/ui'
import ChangePasswordDialog from '../components/ChangePasswordDialog.vue'
import DeleteAccountDialog from '../components/DeleteAccountDialog.vue'
import { TEXT } from '../utils/text'

defineProps<{
  username?: string
  email?: string
  getToken: () => Promise<string | null>
}>()

const emit = defineEmits<{
  passwordUpdated: []
  accountDeleted: []
}>()

const MASKED_PASSWORD = '●●●●●●●●●●●●'

const passwordOpen = ref(false)
const deleteOpen = ref(false)
</script>

<style scoped lang="scss">
.account-details {
  flex: 1 1 auto;
  margin: 0;
  padding: 0 var(--d2e-spacing-m);
  overflow: auto;

  &__field {
    display: flex;
    flex-direction: column;
    gap: var(--d2e-spacing-xxs);
    padding: var(--d2e-spacing-s) 0;
    font-size: 14px;

    &:not(:last-child) {
      border-bottom: 1px solid var(--d2e-color-neutral-lighter);
    }

    dt {
      font-weight: 400;
      line-height: 1.425;
      letter-spacing: 0.25px;
      color: var(--d2e-color-neutral);
    }

    dd {
      margin: 0;
      font-weight: 600;
      line-height: 1.5;
      color: var(--d2e-color-primary);
      overflow-wrap: anywhere;
    }
  }

  // Figma: 16px edit icon 10px from the dots, row as tall as the text; the
  // 32px button keeps its hit area but adds an 8px inset around the icon.
  &__password {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  &__edit {
    margin: -6px 0;
  }

  &__actions {
    display: flex;
    flex-shrink: 0;
    justify-content: flex-end;
    padding: var(--d2e-spacing-m);
  }
}
</style>
