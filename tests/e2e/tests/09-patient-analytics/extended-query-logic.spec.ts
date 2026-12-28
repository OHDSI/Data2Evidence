import type { Locator, Page } from '@playwright/test'
import { test, expect, openAtlasDataExploration } from '../fixtures'
import { deleteExploration, deleteExplorationCard, explorationCard } from '../explorations'
const TEST_NAME = 'patient-analytics-extended-query-logic'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)
test.describe.configure({ retries: process.env.E2E_SINGLE_PASS === '1' ? 0 : 3 }) // TEMP (PR 3920): REVERT before merge // Re-try up to 3 times for flaky tests

const FILTER_NAME = 'Extended Logic Filter'

// The explorations list loads its cards from d2e-webapi. Wait until it has finished
// loading and did not fail, so a missing card means the card is missing, not that the
// list is still loading.
async function waitForExplorationsList(page: Page) {
  await expect(page.getByTestId('explorations-loading')).toBeHidden()
  await expect(page.getByTestId('explorations-error')).toBeHidden()
  await expect(page.getByTestId('explorations-grid').or(page.getByTestId('explorations-empty'))).toBeVisible()
}

// Click something that changes the query and wait for the chart data it triggers.
// A hidden spinner alone also passes when the barchart request failed and the page shows
// an error banner instead of a chart.
async function clickAndWaitForChart(page: Page, target: Locator) {
  const barchart = page.waitForResponse((response) => response.url().includes('/population/json/barchart'))
  await target.click()
  expect((await barchart).status(), 'barchart request status').toBe(200)
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page.getByText('A database error has occurred')).toHaveCount(0)
}

test(TEST_NAME, async ({ page }) => {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await openAtlasDataExploration(page)

  // Remove filters left behind by an earlier attempt that failed before its own cleanup
  await waitForExplorationsList(page)
  const leftovers = explorationCard(page, FILTER_NAME)
  for (let count = await leftovers.count(); count > 0; count--) {
    await deleteExplorationCard(page, leftovers.first())
    await expect(leftovers).toHaveCount(count - 1)
  }

  await page.getByTestId('explorations-new-btn').click()
  await expect(page.getByText('2,694 / 2,694')).toBeVisible()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()

  // Add filtercards
  await page.getByTitle('Add Filter Card').getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Condition Occurrence' }).click()
  await page.getByTitle('Add Filter Card').getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Drug Exposure' }).click()
  await page.getByTitle('Add Filter Card').getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Condition Occurrence' }).click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page.getByText('2,694 / 2,694')).toBeVisible()
  // Add basic data - month of birth
  const monthOfBirthFilter = page.getByTestId('pa-filter-card-patient').getByTitle('Basic Data - Month of Birth')
  await monthOfBirthFilter.click()
  await monthOfBirthFilter.getByRole('textbox').fill('6')
  await monthOfBirthFilter.getByRole('textbox').press('Enter')
  // Add basic data - gender === MALE
  await page.getByTitle('Basic Data - Gender', { exact: true }).locator('div').nth(1).click()
  await page.getByPlaceholder('Enter search term').fill('MALE')
  await page.locator('#patient').getByText('MALE - MALE').waitFor({ state: 'visible' })
  await page.locator('#patient').getByText('MALE - MALE').click()
  await expect(page.getByText('120 / 2,694')).toBeVisible()

  // Click AND to change into OR
  await page.waitForTimeout(5000)
  // This first click closes the gender dropdown first as after adding MALE, it automatically goes to the next tag dropdown selection
  await page.getByRole('button', { name: 'AND ' }).first().click()
  // This one does the actual change to AND
  await clickAndWaitForChart(page, page.getByRole('button', { name: 'AND ' }).first())
  await expect.soft(page).toHaveScreenshot()

  // Click OR to change into AND
  await clickAndWaitForChart(page, page.getByRole('button', { name: 'OR ' }).first())
  await expect.soft(page).toHaveScreenshot()

  // Click AND to change into OR
  await clickAndWaitForChart(page, page.getByRole('button', { name: 'AND ' }).first())

  // Click x1 and ensure only the filtercards that do not associate with any OR condition should be available to select
  await page.getByRole('button', { name: 'Basic Data Month of Birth ◢' }).first().click()
  await expect(page.locator('#pane-right').getByText('Condition Occurrence B')).toBeVisible()
  // await page.getByRole('button', { name: 'Select an Attribute ◢' }).first().click()
  await expect(page.locator('#pane-right').getByText('Condition Occurrence A')).not.toBeVisible()
  // await page.getByRole('button', { name: 'Select an Attribute ◢' }).first().click()
  await expect(page.locator('#pane-right').getByText('Device Exposure A')).not.toBeVisible()

  // Add condition start date to x1
  await page.getByText('Condition Occurrence B').nth(1).hover()
  await clickAndWaitForChart(page, page.locator('#pane-right').getByText('Condition Start Date'))
  await expect.soft(page).toHaveScreenshot()

  // Click and Drag and press drilldown
  await page.mouse.move(800, 200)
  await page.mouse.down({ button: 'left' })
  await page.mouse.move(1200, 600, { steps: 10 })
  await page.mouse.up()
  await page.getByTitle('Filter by Selection').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()

  // Save filter
  await page.getByTestId('pa-save-cohort-btn').click()
  await page.getByRole('textbox', { name: 'Enter name' }).click()
  await page.getByRole('textbox', { name: 'Enter name' }).fill(FILTER_NAME)
  await page.getByTestId('pa-save-dialog-save-btn').click()
  // Wait for save dialog to disappear
  await expect(page.getByText('Save Current Filters')).not.toBeVisible()

  // Remove condition occurrence B and drug exposure A filter cards
  await page.getByText('Drug Exposure A').locator('..').locator('..').locator('.bs-dropdown').click()
  await page.getByRole('menuitem', { name: 'Remove Filter Card' }).click()
  await page.getByText('Condition Occurrence B').locator('..').locator('..').locator('.bs-dropdown').click()
  await page.getByRole('menuitem', { name: 'Remove Filter Card' }).click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  // await expect.soft(page).toHaveScreenshot()

  // Reload saved filter
  await page.locator('#pane-left').getByRole('link', { name: 'Data exploration' }).click()
  await page.getByRole('button', { name: 'Leave without saving' }).click()
  await page.getByTestId('explorations-new-btn').click()
  await page.locator('#pane-left').getByRole('link', { name: 'Data exploration' }).click()
  await waitForExplorationsList(page)
  await page.getByText(FILTER_NAME).click()
  // The active cohort here is a fresh (clean) new cohort, so loading a saved filter no
  // longer prompts the unsaved-changes dialog (#2636). Dismiss it only if it appears.
  await page
    .getByRole('button', { name: 'Leave without saving' })
    .click({ timeout: 3000 })
    .catch(() => {})
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  // await expect.soft(page).toHaveScreenshot()

  // Delete saved filter
  await page.locator('#pane-left').getByRole('link', { name: 'Data exploration' }).click()
  await waitForExplorationsList(page)
  await deleteExploration(page, FILTER_NAME)
  // Wait for delete dialog to disappear
  await expect(page.getByText('Delete Saved Filter')).not.toBeVisible()
  await expect(explorationCard(page, FILTER_NAME)).toHaveCount(0)
})
