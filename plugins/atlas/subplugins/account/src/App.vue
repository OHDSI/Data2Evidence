<template>
  <VThemeProvider theme="d2e">
    <template v-if="route.kind === 'signOut'" />
    <div v-else class="account">
      <Transition name="account__toast">
        <div v-if="passwordUpdated" class="account__toast" role="status">
          <VIcon icon="mdi-check-circle-outline" size="22" class="account__toast-icon" />
          {{ TEXT.passwordDialog.updated }}
        </div>
      </Transition>
      <div class="account__card">
        <div class="account__side">
          <D2eSideMenu
            :model-value="route.section"
            :title="TEXT.myAccount"
            :aria-label="TEXT.myAccount"
            :sections="sections"
            @update:model-value="navigate($event as AccountSection)"
          >
            <template v-if="portals.length" #footer>
              <div v-for="target in portals" :key="target" class="account__portal">
                <D2eButton
                  variant="ghost"
                  block
                  :prepend-icon="PORTAL_LINKS[target].icon"
                  append-icon="mdi-arrow-right"
                  @click="openPortal(target)"
                >
                  {{ PORTAL_LINKS[target].label }}
                </D2eButton>
              </div>
            </template>
          </D2eSideMenu>
        </div>
        <div class="account__content">
          <AccountDetails
            v-if="route.section === DETAILS"
            :username="username"
            :email="email"
            :get-token="token"
            @password-updated="passwordUpdated = true"
            @account-deleted="endSession(true)"
          />
          <LegalTextView v-else-if="legalText" :section="legalText.section" :content="legalText.content" />
        </div>
      </div>
    </div>

  </VThemeProvider>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { VIcon, VThemeProvider } from 'vuetify/components'
import { D2eButton, D2eSideMenu, type D2eSideMenuSection } from '@d2e/ui'
import AccountDetails from './views/AccountDetails.vue'
import LegalTextView from './views/LegalTextView.vue'
import { getEnabledLegalTexts, getMe, getPortalAccess, type LegalText } from './api/account'
import {
  DETAILS,
  LOGOUT_URL,
  PORTAL_URLS,
  parseAccountRoute,
  sectionHash,
  type AccountRoute,
  type AccountSection,
  type PortalTarget,
} from './utils/routes'
import { clearBrowserSession, signOutUrl } from './utils/signOut'
import { tokenEmail, tokenSubject } from './utils/jwt'
import { TEXT } from './utils/text'

interface AuthContext {
  token?: string | null
  user?: { id: string; username: string; email?: string; permissions: string[] } | null
  hasPermission?: (permission: string) => boolean
}

const props = defineProps<{
  authContext?: AuthContext
  getToken?: () => Promise<string>
}>()

const LEGAL_ICONS: Record<LegalText['section'], string> = {
  'terms-of-use': 'mdi-file-document-outline',
  'privacy-policy': 'mdi-shield-search',
  imprint: 'mdi-gavel',
}

const PORTAL_LINKS: Record<PortalTarget, { label: string; icon: string }> = {
  atlas: { label: TEXT.portals.atlas, icon: 'mdi-card-search-outline' },
  admin: { label: TEXT.portals.admin, icon: 'mdi-folder-account-outline' },
  etl: { label: TEXT.portals.etl, icon: 'mdi-source-merge' },
}

const route = ref<AccountRoute>(parseAccountRoute(window.location.hash))
const username = ref<string | undefined>()
const email = ref<string | undefined>(props.authContext?.user?.email)
const legalTexts = ref<LegalText[] | null>(null)
const portals = ref<PortalTarget[]>([])
const passwordUpdated = ref(false)
let passwordUpdatedTimer: ReturnType<typeof setTimeout> | undefined

watch(passwordUpdated, (shown) => {
  clearTimeout(passwordUpdatedTimer)
  if (shown) passwordUpdatedTimer = setTimeout(() => (passwordUpdated.value = false), 5000)
})

const legalText = computed(() => {
  const current = route.value
  return current.kind === 'section' ? legalTexts.value?.find(text => text.section === current.section) : undefined
})

const sections = computed<D2eSideMenuSection[]>(() => {
  const list: D2eSideMenuSection[] = [
    {
      label: TEXT.account,
      items: [{ value: DETAILS, label: TEXT.accountDetails, icon: 'mdi-account-circle' }],
    },
  ]
  if (legalTexts.value?.length) {
    list.push({
      label: TEXT.legalTexts,
      items: legalTexts.value.map(({ section }) => ({
        value: section,
        label: TEXT.legal[section].label,
        icon: LEGAL_ICONS[section],
      })),
    })
  }
  return list
})

async function token(): Promise<string | null> {
  return (await props.getToken?.()) || props.authContext?.token || null
}

function navigate(section: AccountSection): void {
  window.location.hash = sectionHash(section)
}

function openPortal(target: PortalTarget): void {
  window.location.assign(PORTAL_URLS[target])
}

function syncRoute(): void {
  route.value = parseAccountRoute(window.location.hash)
  redirectUnavailableSection()
}

function redirectUnavailableSection(): void {
  if (legalTexts.value === null || route.value.kind !== 'section' || route.value.section === DETAILS) return
  if (!legalText.value) window.location.replace(sectionHash(DETAILS))
}

// Atlas's own Sign Out only drops its token; this ends the D2E session.
function endSession(accountDeleted = false): void {
  // The request uses keepalive so navigation never waits on a failed gateway.
  const host = window as Window & { ohdsiSignOut?: () => Promise<void> }
  void host.ohdsiSignOut?.().catch(() => {})
  const url = signOutUrl(window.location.origin)
  if (url !== LOGOUT_URL) clearBrowserSession()
  // The portal's public page reads this after the logout and shows that the account was deleted.
  if (accountDeleted) sessionStorage.setItem(ACCOUNT_DELETED_KEY, '1')
  window.location.replace(url)
}

watch(
  () => route.value.kind,
  kind => {
    if (kind === 'signOut') endSession()
  },
  { immediate: true },
)

const ROUTE_EVENTS = ['hashchange', 'single-spa:routing-event'] as const
const ACCOUNT_DELETED_KEY = 'd2e_account_deleted'

onMounted(async () => {
  ROUTE_EVENTS.forEach((event) => window.addEventListener(event, syncRoute))
  // The page is already navigating away to sign out.
  if (route.value.kind === 'signOut') return
  const bearer = await token()
  email.value ??= tokenEmail(bearer)
  const subject = tokenSubject(bearer)
  const [me, legal, access] = await Promise.allSettled([
    getMe(bearer),
    getEnabledLegalTexts(),
    subject ? getPortalAccess(subject, bearer) : Promise.resolve([]),
  ])
  if (me.status === 'fulfilled' && me.value?.username) username.value = me.value.username
  legalTexts.value = legal.status === 'fulfilled' ? legal.value : []
  if (access.status === 'fulfilled') portals.value = access.value
  redirectUnavailableSection()
})

onBeforeUnmount(() => {
  ROUTE_EVENTS.forEach((event) => window.removeEventListener(event, syncRoute))
  clearTimeout(passwordUpdatedTimer)
})
</script>

<style lang="scss">
// single-spa-vue mounts into its own container inside Atlas3's mount point.
#plugin-account > .single-spa-container {
  height: 100%;
}
</style>

<style scoped lang="scss">
.account {
  position: relative;
  box-sizing: border-box;
  height: 100%;
  padding: var(--d2e-spacing-m);
  background: var(--d2e-color-neutral-lightest);
  font-family: var(--d2e-font-family);

  &__card {
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--d2e-color-white);
    border-radius: var(--d2e-radius-lg);
    box-shadow: var(--d2e-elevation-page);
  }

  &__side {
    flex-shrink: 0;
    border-right: 1px solid var(--d2e-color-neutral-lighter);
  }

  &__portal {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    height: 44px;
    border-top: 1px solid var(--d2e-color-neutral-lighter);

    &:last-child {
      margin-bottom: calc(-1 * var(--d2e-spacing-xs));
    }

    :deep(.d2e-button) {
      padding: 0 var(--d2e-spacing-xs-s);
      font-weight: 600;
    }

    :deep(.v-btn__content) {
      flex: 1 1 auto;
      justify-content: flex-start;
    }

    :deep(.v-btn__prepend),
    :deep(.v-btn__append) {
      margin: 0;
    }

    :deep(.v-btn__prepend) {
      margin-inline-end: var(--d2e-spacing-xs);
    }

    :deep(.v-btn__append) {
      margin-inline-start: var(--d2e-spacing-xs);
    }

    :deep(.v-btn__prepend .v-icon),
    :deep(.v-btn__append .v-icon) {
      font-size: 22px;
    }
  }

  &__content {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;

    :deep(.account-section__header) {
      padding: var(--d2e-spacing-m) var(--d2e-spacing-m) var(--d2e-spacing-s);
    }
  }
}

// Figma 3224:94514: top right, 12px under the navbar and 16px from the edge.
.account__toast {
  position: absolute;
  top: var(--d2e-spacing-xs-s);
  right: var(--d2e-spacing-s);
  z-index: 10;
  display: flex;
  align-items: center;
  padding: 6px var(--d2e-spacing-s);
  border-radius: var(--d2e-radius-md);
  background: var(--d2e-color-success-light);
  filter: drop-shadow(0 0 5px rgba(0, 0, 0, 0.1));
  font-size: 14px;
  line-height: 1.5;
  color: var(--d2e-color-neutral-black);

  &-icon {
    margin: 7px var(--d2e-spacing-xs-s) 7px 0;
    color: var(--d2e-color-success);
  }

  &-enter-active,
  &-leave-active {
    transition: opacity 0.2s;
  }

  &-enter-from,
  &-leave-to {
    opacity: 0;
  }
}
</style>
