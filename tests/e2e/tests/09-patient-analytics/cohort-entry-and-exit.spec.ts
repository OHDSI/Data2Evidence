import type { Page } from '@playwright/test'
import {
  test,
  expect,
  openAdminPortalFromAtlas,
  openAtlasDataExploration,
  openAtlasPortalFromAdmin
} from '../fixtures'

const TEST_NAME = 'patient-analytics-cohort-entry-and-exit'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)
test.describe.configure({ retries: 3 }) // Re-try up to 3 times for flaky tests

async function openPaConfigAppTab(page: Page, dataModel: string) {
  await page.getByRole('link', { name: 'Setup' }).click()
  await page
    .locator('div')
    .filter({ hasText: /^Data exploration configurationConfigure data explorationConfigure$/ })
    .getByTestId('button')
    .click()
  await page.locator('[id="__xmlview0--dataModelConfigurationsCombo-arrow"]').click()
  await page.getByRole('option', { name: dataModel, exact: true }).click()
  await page.locator('[id="__filter1-tab"]').click()
  await page.waitForTimeout(1000) // Wait is required for pa config to populate the buttons with selected data model
}

// Set "Enable Cohort Entry & Exit" and save. The UI5 form keeps filling in for a moment after
// the tab opens, so a single click can be undone; retry until the switch holds the value.
async function setCohortEntryExit(page: Page, enabled: boolean, dataModel: string) {
  await openPaConfigAppTab(page, dataModel)
  const checkbox = page.getByRole('checkbox', { name: 'Enable Cohort Entry & Exit :' })
  await expect(async () => {
    if ((await checkbox.isChecked()) !== enabled) {
      await checkbox.click()
      await page.waitForTimeout(500) // Wait is required for pa config UI to change slider value
    }
    await expect(checkbox).toBeChecked({ checked: enabled, timeout: 2000 })
  }).toPass({ timeout: 30000 })
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Configuration saved.')).toBeVisible()
}

test(TEST_NAME, async ({ page, target }) => {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await openAdminPortalFromAtlas(page)

  await setCohortEntryExit(page, true, target.dataModelConfigName)
  try {
    // Go to cohorts screen and test CEE
    await openAtlasPortalFromAdmin(page)
    await openAtlasDataExploration(page)
    await page.getByTestId('explorations-new-btn').click()
    await page.getByTitle('Add Filter Card').getByRole('button').click()
    await page.getByRole('menuitem', { name: 'Visit' }).click()
    await page.getByTitle('Add Filter Card').getByRole('button').click()
    await page.getByRole('menuitem', { name: 'Condition Occurrence' }).click()
    await expect(page.locator('.loading-animation-component')).not.toBeVisible()
    await page.getByRole('button', { name: 'Entry Select a Filter Card ◢' }).click()
    await page.locator('#pane-right').getByText('Visit A').click()
    await expect(page.locator('.loading-animation-component')).not.toBeVisible()
    await page.getByRole('button', { name: 'Exit Select a Filter Card ◢' }).click()
    await page.locator('#pane-right').getByRole('list').getByText('Condition Occurrence A').click()
    await expect(page.locator('.loading-animation-component')).not.toBeVisible()
    await page.waitForTimeout(2000) // Wait 2 seconds for "A filter card has been added..." popup in previous action to disappear
    await expect(page).toHaveScreenshot()

    // Change AND to OR, CEE should be removed from filtercards
    await page.getByRole('button', { name: 'AND ' }).click()
    await expect(page.locator('.loading-animation-component')).not.toBeVisible()
    await expect(page).toHaveScreenshot()
  } finally {
    // Always switch CEE off again: later PA specs and their screenshots assume it is off.
    // The cohort has unsaved changes (filter cards + Entry/Exit + AND→OR), so navigating
    // away prompts the unsaved-changes dialog (#2636). Confirm leaving so nav proceeds.
    if (!(await page.getByRole('link', { name: 'Setup' }).isVisible())) {
      await page.getByRole('button', { name: 'admin', exact: true }).click()
      await page.getByTestId('account-menu-plugin:account:my-account').click()
      await page
        .getByRole('button', { name: 'Leave without saving' })
        .click({ timeout: 3000 })
        .catch(() => {})
      await page.getByRole('button', { name: 'Go to admin portal' }).click()
      await page.getByRole('heading', { name: 'Users' }).waitFor({ state: 'visible' })
    }
    await setCohortEntryExit(page, false, target.dataModelConfigName)
  }
})
