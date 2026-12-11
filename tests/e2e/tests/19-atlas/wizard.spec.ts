import { test, expect } from '../fixtures'
import type { Page } from '@playwright/test'
import { MINUTE_1, MINUTE_2 } from '../const'

/**
 * The Atlas wizard tab (plugins/ui/apps/wizards, Analysis -> Wizard), on the
 * demo dataset: pick a wizard, fill and validate its form, and open the
 * dashboard modal. Rendering the Shiny dashboard itself needs assets built for
 * the dataset, which tests/09-patient-analytics/wizard.spec.ts covers; here the
 * modal must load the dataset's dashboard URL.
 */

const TEST_NAME = 'atlas-wizard'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

async function login(page: Page) {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Demo dataset').first()).toBeVisible({ timeout: MINUTE_1 })
}

/** Atlas shows its SNOMED licence dialog in a new session; close it without accepting. */
async function closeLicenceDialog(page: Page) {
  const licence = page.getByRole('dialog').filter({ hasText: 'License Agreement' })
  if (await licence.isVisible()) {
    await licence.getByRole('button').first().click()
    await expect(licence).toBeHidden()
  }
}

/**
 * The year pickers are design-system selects: open one from the keyboard (its
 * input sits under Vuetify's field overlay, so a pointer click on it is
 * refused) and click the year.
 */
async function chooseYear(page: Page, name: 'From year *' | 'To year *', year: string) {
  await page.getByRole('combobox', { name }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('option', { name: year, exact: true }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
}

test(TEST_NAME, async ({ page }) => {
  await login(page)
  await page.goto('/atlas/#/analysis/x/wizards/wizards')
  await expect(page.getByRole('heading', { name: 'Calculate Incidence' })).toBeVisible({ timeout: MINUTE_1 })
  await closeLicenceDialog(page)

  await test.step('Find a wizard by search, in grid and list view', async () => {
    const search = page.getByRole('textbox', { name: 'Search wizards' })
    await search.fill('mort')
    await expect(page.getByRole('heading', { name: 'Calculate Mortality' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Calculate Incidence' })).toHaveCount(0)

    await page.getByRole('group', { name: 'Wizard view' }).getByRole('button').nth(1).click()
    await expect(page.getByTestId('wizard-list')).toBeVisible()
    await expect(page.getByTestId('wizard-list')).toContainText('Calculate Mortality')
    await page.getByRole('group', { name: 'Wizard view' }).getByRole('button').nth(0).click()
    await search.fill('')
    await expect(page.getByTestId('wizard-grid')).toBeVisible()
  })

  await test.step('Open Calculate Incidence and require its fields', async () => {
    await page.getByRole('heading', { name: 'Calculate Incidence' }).click()
    await expect(page.getByRole('heading', { name: 'Calculate Incidence', level: 2 })).toBeVisible()
    await page.getByRole('button', { name: 'Generate' }).click()
    await expect(page.getByText('Age Range is required')).toBeVisible()
    await expect(page.getByText('From year is required')).toBeVisible()
    await expect(page.getByText('Condition 1 is required')).toBeVisible()
  })

  await test.step('Fill the form; a reversed year range is refused', async () => {
    await page.getByRole('textbox', { name: 'Age Range *' }).fill('>=18')
    await chooseYear(page, 'From year *', '2020')
    await chooseYear(page, 'To year *', '2018')
    await expect(page.getByText('To year must be greater than or equal to from year')).toBeVisible()
    await chooseYear(page, 'To year *', '2022')
    await expect(page.getByText('To year must be greater than or equal to from year')).toHaveCount(0)

    const condition = page.getByRole('combobox', { name: 'Condition 1 *' })
    await condition.fill('bronch')
    await page.getByRole('option', { name: /Acute bronchitis/ }).click()
    await expect(condition).toHaveValue(/Acute bronchitis/)
    await page.getByLabel('Exclude descendants').check()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  await test.step('Generate opens the dashboard for the dataset', async () => {
    await page.getByRole('button', { name: 'Generate' }).click()
    const dashboard = page.locator('iframe[title="Wizard analysis dashboard"]')
    await expect(dashboard).toBeAttached({ timeout: MINUTE_2 })
    await expect(dashboard).toHaveAttribute(
      'src',
      /\/gateway\/api\/dataset\/shiny-live\/[0-9a-f-]+_cohort_calculate-incidence_python\/$/
    )
  })

  await test.step('Closing the dashboard keeps the form, and Back returns to the list', async () => {
    await page.getByRole('dialog', { name: 'Wizard dashboard' }).getByRole('button', { name: /close/i }).click()
    await expect(page.getByRole('dialog', { name: 'Wizard dashboard' })).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: 'Age Range *' })).toHaveValue('>=18')
    await expect(page.getByRole('combobox', { name: 'Condition 1 *' })).toHaveValue(/Acute bronchitis/)

    await page.getByRole('button', { name: 'Back to wizard selection' }).click()
    await expect(page.getByRole('heading', { name: 'Calculate Incidence' })).toBeVisible()
  })
})
