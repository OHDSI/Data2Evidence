<template>
  <D2eDialog
    :model-value="modelValue"
    :title="TEXT.changePassword"
    :busy="saving"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-if="error" #header-append>
      <div class="change-password__alert" role="alert">
        <v-icon icon="mdi-alert-circle-outline" size="22" class="change-password__alert-icon" />
        <p class="change-password__alert-text">{{ error }}</p>
      </div>
    </template>

    <div class="change-password">
      <D2eTextField
        v-model="oldPassword"
        :label="TEXT.passwordDialog.oldPassword"
        :type="oldPasswordShown ? 'text' : 'password'"
        autocomplete="current-password"
        required
        autofocus
        hide-details="auto"
        density="compact"
      >
        <template #append-inner>
          <D2eIconButton
            size="sm"
            :icon="oldPasswordShown ? 'mdi-eye-off' : 'mdi-eye'"
            :ariaLabel="oldPasswordShown ? TEXT.passwordDialog.hidePassword : TEXT.passwordDialog.showPassword"
            @click="oldPasswordShown = !oldPasswordShown"
          />
        </template>
      </D2eTextField>
      <div class="change-password__new">
        <div class="change-password__field">
          <D2eTextField
            v-model="password"
            :label="TEXT.passwordDialog.newPassword"
            :type="passwordShown ? 'text' : 'password'"
            autocomplete="new-password"
            required
            hide-details="auto"
            density="compact"
          >
            <template #append-inner>
              <D2eIconButton
                size="sm"
                :icon="passwordShown ? 'mdi-eye-off' : 'mdi-eye'"
                :ariaLabel="passwordShown ? TEXT.passwordDialog.hidePassword : TEXT.passwordDialog.showPassword"
                @click="passwordShown = !passwordShown"
              />
            </template>
          </D2eTextField>
          <ul class="change-password__rules" data-testid="password-rules">
            <li
              v-for="rule in rules"
              :key="rule.id"
              class="change-password__rule"
              :class="{ 'change-password__rule--met': rule.met }"
            >
              <v-icon :icon="rule.met ? 'mdi-check-circle' : 'mdi-radiobox-blank'" size="20" />
              <span>{{ rule.label }}</span>
            </li>
          </ul>
        </div>
        <D2eButton variant="ghost" @click="generate">{{ TEXT.passwordDialog.generate }}</D2eButton>
      </div>
    </div>

    <template #actions>
      <D2eButton variant="secondary" block :disabled="saving" @click="emit('update:modelValue', false)">
        {{ TEXT.passwordDialog.cancel }}
      </D2eButton>
      <D2eButton block :loading="saving" :disabled="!canSubmit" @click="submit">
        {{ TEXT.passwordDialog.submit }}
      </D2eButton>
    </template>
  </D2eDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { VIcon } from 'vuetify/components'
import { D2eButton, D2eDialog, D2eIconButton, D2eTextField } from '@d2e/ui'
import { changeMyPassword } from '../api/account'
import { ApiError } from '../api/client'
import { generatePassword, meetsAllRules, meetsRule, MIN_PASSWORD_LENGTH, PASSWORD_RULES } from '../utils/password'
import { TEXT } from '../utils/text'

const props = defineProps<{
  modelValue: boolean
  getToken: () => Promise<string | null>
}>()

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  updated: []
}>()

const oldPassword = ref('')
const password = ref('')
const passwordShown = ref(false)
const oldPasswordShown = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)

const RULE_LABELS = {
  length: TEXT.passwordDialog.rules.length(MIN_PASSWORD_LENGTH),
  letter: TEXT.passwordDialog.rules.letter,
  number: TEXT.passwordDialog.rules.number,
  special: TEXT.passwordDialog.rules.special,
}

const rules = computed(() =>
  PASSWORD_RULES.map(id => ({ id, label: RULE_LABELS[id], met: meetsRule(password.value, id) })),
)
const canSubmit = computed(() => oldPassword.value.length > 0 && meetsAllRules(password.value))

watch(
  () => props.modelValue,
  () => {
    oldPassword.value = ''
    password.value = ''
    passwordShown.value = false
    oldPasswordShown.value = false
    saving.value = false
    error.value = null
  },
)

function generate(): void {
  passwordShown.value = true
  password.value = generatePassword()
}

async function submit(): Promise<void> {
  if (!canSubmit.value) return
  saving.value = true
  error.value = null
  try {
    await changeMyPassword(oldPassword.value, password.value, await props.getToken())
    emit('updated')
    emit('update:modelValue', false)
  } catch (err) {
    error.value = (err instanceof ApiError && err.serverMessage) || TEXT.passwordDialog.failed
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
// Figma 2940:58816 (checklist) and 2940:58863 (failed).
.change-password {
  display: flex;
  flex-direction: column;
  gap: var(--d2e-spacing-m);

  &__new {
    display: flex;
    align-items: flex-start;
    gap: var(--d2e-spacing-s);
  }

  &__field {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--d2e-spacing-xxs);
    min-width: 0;
  }

  &__rules {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  &__rule {
    display: flex;
    align-items: center;
    gap: var(--d2e-spacing-xs);
    height: 24px;
    font-size: 12px;
    line-height: 1.667;
    letter-spacing: 0.4px;
    color: var(--d2e-color-neutral);

    .v-icon {
      width: 24px;
      color: rgba(0, 0, 0, 0.6);
    }

    &--met .v-icon {
      color: var(--d2e-color-success);
    }
  }

  &__alert {
    display: flex;
    align-items: flex-start;
    padding: 6px var(--d2e-spacing-m);
    background: var(--d2e-color-alarm-light);
  }

  &__alert-icon {
    margin: 7px var(--d2e-spacing-xs-s) 7px 0;
    color: var(--d2e-color-alarm);
  }

  &__alert-text {
    margin: 0;
    padding: var(--d2e-spacing-xs) 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--d2e-color-neutral-black);
  }
}
</style>
