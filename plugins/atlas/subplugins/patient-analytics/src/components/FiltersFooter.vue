<template>
  <div class="filters-footer">
    <!-- "Enable sharing" sits in its own row at the bottom of the side panel, directly above the action buttons. -->
    <div v-if="canShare" class="filters-footer__share" data-testid="pa-share-cohort-row">
      <v-checkbox
        v-model="shareBookmark"
        :label="getText('MRI_PA_BMK_SHARED_BOOKMARK_TEXT')"
        density="compact"
        hide-details
        class="filters-footer__share-checkbox"
        data-testid="pa-share-cohort-checkbox"
      ></v-checkbox>
      <span class="filters-footer__share-info" data-testid="pa-share-cohort-info">
        <v-icon icon="mdi-information-outline" size="16"></v-icon>
        <v-tooltip activator="parent" location="right" max-width="222" content-class="filters-footer__share-tooltip">
          {{ getText('MRI_PA_BMK_SHARED_BOOKMARK_TOOLTIP') }}
        </v-tooltip>
      </span>
    </div>
    <div class="filters-footer__actions d-flex align-items-center" style="justify-content: space-between; width: 100%">
      <div>
        <d4l-button
          class="unicode-icon"
          :text="getRefreshUnicodeCharacter()"
          :title="getText('MRI_PA_TOOLTIP_RESET_FILTERS')"
          @click="openResetDialog"
          style="--border-radius-button: 9999px; margin-left: 8px; margin-right: 8px"
          data-testid="pa-reset-filters-btn"
        />
      </div>
      <div class="d-flex justify-content-center align-items-center">
        <bs-dropdown variant="link" size="sm" no-caret style="margin-left: 8px">
          <template v-slot:button-content>
            <d4l-button
              v-if="!splitAddButton"
              :text="getText('MRI_PA_VB_CREATE_FILTERS')"
              :title="
                this.hasExceededMaxFilterCount
                  ? getText(
                      'MRI_PA_TOOLTIP_CREATE_FILTERS_DISABLED_DUE_TO_EXCEEDING_MAX_FILTERCARD_COUNT',
                      this.maxFiltercardCount
                    )
                  : getText('MRI_PA_TOOLTIP_CREATE_FILTERS')
              "
              :disabled="this.hasExceededMaxFilterCount"
              data-testid="pa-add-filter-btn"
            />
            <d4l-button
              v-else
              :text="getText('MRI_PA_VB_CREATE_FILTERS_INCLUDED')"
              :title="getText('MRI_PA_TOOLTIP_CREATE_FILTERS_INCLUDED')"
            />
          </template>
          <div class="dropdown-scroll">
            <template v-for="item in getFilterCardMenu" :key="item">
              <bs-dropdown-item-button :data-key="item.key" @click="onAddFilterCardMenuItemSelected(item.key)">{{
                item.text
              }}</bs-dropdown-item-button>
            </template>
          </div>
        </bs-dropdown>
        <bs-dropdown v-if="splitAddButton" variant="link" size="sm" no-caret dropup>
          <template v-slot:button-content>
            <d4l-button
              :text="getText('MRI_PA_VB_CREATE_FILTERS_EXCLUDED')"
              :title="getText('MRI_PA_TOOLTIP_CREATE_FILTERS_INCLUDED')"
              style="margin-left: 8px"
            />
          </template>
          <div class="dropdown-scroll">
            <template v-for="item in getFilterCardMenu" :key="item">
              <bs-dropdown-item-button :data-key="item.key" @click="onAddFilterCardMenuItemSelected(item.key, true)">{{
                item.text
              }}</bs-dropdown-item-button>
            </template>
          </div>
        </bs-dropdown>
      </div>
      <div class="d-flex align-items-center">
        <d4l-button
          ref="saveBookmarkButton"
          :disabled="!hasChanges || this.isSavingBookmark"
          :text="getText('MRI_PA_BUTTON_SAVE')"
          :title="getText('MRI_PA_BUTTON_SAVE')"
          @click="openSaveBookmark"
          style="margin-left: 8px; margin-right: 8px"
          data-testid="pa-save-cohort-btn"
        />
      </div>
    </div>

    <D2eDialog
      v-model="showSaveBookmark"
      :busy="getBookmarksLoading"
      :title="getText('MRI_PA_TITLE_SAVE_BOOKMARK')"
      data-testid="pa-modal-wrapper"
      @close="closeSaveBookmark"
    >
      <D2eTextField
        v-model="cohortName"
        :label="getText('MRI_PA_COLL_ENTER_NAME')"
        :error-messages="cohortNameErrors"
        :maxlength="maxLength + 1"
        required
        autofocus
        data-testid="pa-save-dialog-name-input"
        @keydown.enter="saveBookmark"
      />
      <template #actions>
        <D2eButton
          variant="secondary"
          data-testid="pa-save-dialog-cancel-btn"
          @click="closeSaveBookmark"
        >
          {{ getText('MRI_PA_BUTTON_CANCEL') }}
        </D2eButton>
        <D2eButton
          :disabled="hasExceededLength || getBookmarksLoading || isSavingBookmark"
          data-testid="pa-save-dialog-save-btn"
          @click="saveBookmark"
        >
          {{ getText('MRI_PA_BUTTON_SAVE') }}
        </D2eButton>
      </template>
    </D2eDialog>

    <D2eDialog
      v-model="showResetDialog"
      :title="getText('MRI_PA_RESET_FILTERS_TITLE')"
      data-testid="pa-modal-wrapper"
      @close="closeResetDialog"
    >
      <p class="reset-dialog-text">{{ getText('MRI_PA_TXT_RESET_FILTERS') }}</p>
      <template #actions>
        <D2eButton
          variant="secondary"
          data-testid="pa-reset-dialog-cancel-btn"
          @click="closeResetDialog"
        >
          {{ getText('MRI_PA_BUTTON_CANCEL') }}
        </D2eButton>
        <D2eButton
          v-focus
          data-testid="pa-reset-dialog-confirm-btn"
          @click="reset"
        >
          {{ getText('MRI_PA_RESET_FILTERS_OK') }}
        </D2eButton>
      </template>
    </D2eDialog>
  </div>
</template>

<script lang="ts">
import { mapActions, mapGetters, mapMutations, useStore } from 'vuex'
import appButton from '../lib/ui/app-button.vue'
import bsDropdown from '../lib/ui/bs-dropdown.vue'
import bsDropdownItemButton from '../lib/ui/bs-dropdown-item-button.vue'
import * as types from '../store/mutation-types'
import { D2eButton, D2eDialog, D2eTextField } from '@d2e/ui'
import { usePortalContext } from '../composables/usePortalContext'
import { useNotificationStore } from '../stores/notifications'
import { isBookmarkSaveSuccess } from '@/utils/BookmarkUtils'
import { useUserRole } from '../composables/useUserRole'
import { useUnsavedChanges } from '../composables/useUnsavedChanges'

export default {
  name: 'filtersFooter',
  props: {
    splitAddButton: {
      type: Boolean,
      required: false,
      default: false,
    },
  },
  setup() {
    const store = useStore()
    const portalContext = usePortalContext()
    const { canShare } = useUserRole()
    return { canShare, portalContext, unsavedChanges: useUnsavedChanges() }
  },
  data() {
    return {
      showSaveBookmark: false,
      shareBookmark: false,
      savedShareBookmark: false,
      showResetDialog: false,
      saveDialogWidth: 260,
      cohortNameValidationState: 'valid' as 'invalid' | 'valid' | 'empty',
      cohortName: '',
      isSavingBookmark: false,
      latestSaveId: 0,
      maxLength: 255,
      maxFiltercardCount: 10,
    }
  },
  mounted() {
    try {
      // Get maxFiltercardCount from config if available.
      this.maxFiltercardCount =
        this.getMriFrontendConfig?._internalConfig.panelOptions.maxFiltercardCount || this.maxFiltercardCount
    } catch (error) {
      console.error('FilterFooter mounted error:', error)
    }
  },
  beforeUnmount() {
    this.unsavedChanges.setUnsavedSharing(false)
  },
  computed: {
    ...mapGetters([
      'getFilterCardMenu',
      'getFilterCardCount',
      'getText',
      'getBookmarksData',
      'getBookmarks',
      'getBookmarksLoading',
      'getMriFrontendConfig',
      'getActiveBookmark',
      'getCurrentBookmarkHasChanges',
      'getBookmark',
      'getBookmarkByNameAndUsername',
    ]),
    hasChanges() {
      // For regular D2E bookmarks, use existing logic with null checks
      return this.getActiveBookmark?.isNew || this.getCurrentBookmarkHasChanges || this.shareChanged
    },
    shareChanged(): boolean {
      return this.canShare && this.shareBookmark !== this.savedShareBookmark
    },
    isNewCohort() {
      return this.getActiveBookmark?.isNew
    },
    cohortNameErrors(): string[] {
      const errors: string[] = []
      if (this.cohortNameValidationState === 'invalid') {
        errors.push(this.getText('MRI_PA_INVALID_NAME_ERROR'))
      }
      if (this.cohortNameValidationState === 'empty') {
        errors.push(this.getText('MRI_PA_BMK_EMPTY_NAME_ERROR'))
      }
      if (this.hasExceededLength) {
        errors.push('Filter name must not exceed 255 characters')
      }
      return errors
    },
    hasExceededLength() {
      return this.cohortName.length > this.maxLength
    },
    hasExceededMaxFilterCount() {
      const filtercardCount = this.getFilterCardCount({
        excludeBasicCard: true,
        excludedOnly: false,
        matchType: 'matchall',
      })
      return filtercardCount >= this.maxFiltercardCount
    },
    isNotUserSharedBookmark() {
      const username = this.portalContext.username
      return this.getActiveBookmark.shared && username !== this.getActiveBookmark.user_id
    },
    needsSaveDialog() {
      // Only flows that create a new cohort record require a name from the user.
      return this.isNewCohort || this.isNotUserSharedBookmark
    },
  },
  watch: {
    getActiveBookmark: {
      handler(newVal) {
        this.shareBookmark = !!newVal?.shared
        this.savedShareBookmark = this.shareBookmark
      },
      immediate: true,
    },
    shareChanged: {
      handler(changed: boolean) {
        this.unsavedChanges.setUnsavedSharing(changed)
      },
      immediate: true,
    },
  },
  methods: {
    ...mapActions(['fireBookmarkQuery', 'loadbookmarkToState', 'resetChart']),
    ...mapMutations([types.CONFIG_SET_HAS_ASSIGNED, types.SET_ACTIVE_BOOKMARK, types.SET_ACTIVE_BOOKMARK_BASELINE]),
    onAddFilterCardMenuItemSelected(configPath, isExclusion = false) {
      this.$emit('add', {
        configPath,
        isExclusion,
        boolFilterContainerId: null,
      })
    },
    openSaveBookmark() {
      // An already-saved cohort owned by the current user saves straight away and reports
      // via the success toast. The dialog is only needed when a name has to be supplied.
      if (this.needsSaveDialog) {
        this.showSaveBookmark = true
        return
      }
      this.saveBookmark()
    },
    closeSaveBookmark() {
      this.showSaveBookmark = false
      this.cohortNameValidationState = 'valid'
    },
    closeResetDialog() {
      this.showResetDialog = false
    },
    openResetDialog() {
      this.showResetDialog = true
    },
    async saveBookmark() {
      if (this.isSavingBookmark) return
      if (this.hasChanges) {
        if (this.hasExceededLength) return

        this.cohortName = this.cohortName.trim()
        const bookmark = this.getBookmarksData
        const activeBookmark = this.getActiveBookmark
        const isNewBookmark = activeBookmark?.isNew || false

        // Check if the new name is empty only for new bookmarks
        if (isNewBookmark && !this.cohortName.length) {
          this.cohortNameValidationState = 'empty'
          return
        }

        const username = this.portalContext.username

        // For updates without a new name, use the existing bookmark name
        const bookmarkName = this.cohortName.length > 0 ? this.cohortName : activeBookmark.bookmarkname

        // Check for duplicate names only if a new name is provided
        if (this.cohortName.length > 0) {
          if (this.getBookmarksLoading) return
          for (const bookmark of this.getBookmarks) {
            if (username === bookmark.user_id && bookmark.bookmarkname === this.cohortName) {
              this.cohortNameValidationState = 'invalid'
              return
            }
          }
        }

        this.isSavingBookmark = true
        this.latestSaveId += 1
        const writtenShare = this.shareBookmark
        const saveId = this.latestSaveId
        let isDialogReleased = false

        try {
          const isInsert = isNewBookmark || this.isNotUserSharedBookmark
          let result

          if (isInsert) {
            const params = {
              cmd: 'insert',
              bookmarkname: bookmarkName,
              shareBookmark: this.shareBookmark,
              bookmark: JSON.stringify(bookmark),
            }
            result = await this.fireBookmarkQuery({ params, method: 'post', suppressToast: true })
          } else {
            const request = {
              cmd: 'update',
              bookmark: JSON.stringify(bookmark),
              shareBookmark: this.shareBookmark,
            }
            result = await this.fireBookmarkQuery({
              method: 'put',
              params: request,
              bookmarkId: activeBookmark.bmkId,
              suppressToast: true,
            })
          }

          // fireBookmarkQuery reports a failed insert or update itself and then resolves,
          // so a resolved promise is not proof that the cohort was saved. Only a success
          // payload is. Stopping here leaves the cohort dirty, which is the safe direction.
          if (!isBookmarkSaveSuccess(result)) {
            return
          }

          const savedBmkId = isInsert ? result.bmkId : activeBookmark.bmkId
          if (isInsert) {
            this[types.SET_ACTIVE_BOOKMARK]({
              bmkId: savedBmkId,
              bookmarkname: bookmarkName,
              bookmark: JSON.stringify(bookmark),
              user_id: username,
              shared: this.shareBookmark,
              paConfigId: this.getMriFrontendConfig.getPaConfigId(),
              isNew: false,
            })
          }

          // Baseline the payload that was written, before the cohort list refresh: waiting
          // for that refresh is what left a saved cohort reporting dirty (#3341).
          this[types.SET_ACTIVE_BOOKMARK_BASELINE](bookmark)
          this.savedShareBookmark = writtenShare

          const successMessage = isInsert
            ? this.getText('MRI_PA_SAVE_BMK_SUCCESS')
            : this.getText('MRI_PA_UPDATE_BMK_SUCCESS')

          // Close the dialog right after the save succeeds so the success toast is shown
          // after the modal closes, not while the subsequent list refresh is still running.
          this.cohortName = ''
          this.closeSaveBookmark()
          isDialogReleased = true
          useNotificationStore().setToastMessage({ text: successMessage })
          this.isSavingBookmark = false

          await this.fireBookmarkQuery({ method: 'get', params: { cmd: 'loadAll' } })
          const isSupersededSave = saveId !== this.latestSaveId || this.getActiveBookmark?.bmkId !== savedBmkId
          const savedBookmark = this.getBookmarkByNameAndUsername(bookmarkName, username)
          if (isSupersededSave || !savedBookmark) {
            return
          }
          // SET_ACTIVE_BOOKMARK clears the baseline, so it has to be captured again. Live
          // state here would mark edits made during the refresh clean although they were
          // never written, so the written payload is used again.
          this[types.SET_ACTIVE_BOOKMARK](savedBookmark)
          this[types.SET_ACTIVE_BOOKMARK_BASELINE](bookmark)
        } catch (error) {
          console.error('Error during bookmark save or reload:', error)
        } finally {
          if (saveId === this.latestSaveId) {
            this.isSavingBookmark = false
          }
          if (!isDialogReleased) {
            this.cohortName = ''
            this.closeSaveBookmark()
          }
        }
      }
    },
    async reset() {
      try {
        await this.resetChart()
      } finally {
        this.closeResetDialog()
      }
    },
    getRefreshUnicodeCharacter() {
      const charSpan = document.createElement('textarea')
      charSpan.innerHTML = '&#8634;'
      return charSpan.value
    },
    showChart() {
      this.$emit('showChart')
    },
    showPatientList() {
      this.$emit('showPatientList')
    },
  },
  components: {
    appButton,
    bsDropdown,
    bsDropdownItemButton,
    D2eButton,
    D2eDialog,
    D2eTextField,
  },
}
</script>
