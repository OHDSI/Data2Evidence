import { test, expect } from '../fixtures'
import type { Locator } from '@playwright/test'
import {
  dashboardDialog,
  fillValidIncidenceForm,
  generateButton,
  openWizard,
  openWizardSession,
  type WizardSession
} from './wizard-helpers'
import { MINUTE_2 } from '../const'

/**
 * Generate and the dashboard popup, as the original React wizard shows them. Rendering the Shiny
 * dashboard itself needs assets built for the dataset (tests/09-patient-analytics/wizard.spec.ts);
 * here the popup must load the dataset's dashboard URL.
 * See wizard-helpers.ts: a failure on the Vue port is a difference to record and fix.
 */

let session: WizardSession
let form: Locator

test.beforeAll(async ({ browser }) => {
  session = await openWizardSession(browser)
})

test.afterAll(async () => {
  await session?.close()
})

test.beforeEach(async () => {
  form = await openWizard(session.page)
  await fillValidIncidenceForm(session.page, form)
})

const DASHBOARD_URL = /\/gateway\/api\/dataset\/shiny-live\/[0-9a-f-]+_cohort_calculate-incidence_python\/$/

test('Generate opens the dashboard popup for the dataset', async () => {
  const { page } = session
  await generateButton(page).click()
  const dialog = dashboardDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Wizard dashboard', level: 2 })).toBeVisible()
  const dashboard = page.locator('iframe[title="Wizard analysis dashboard"]')
  await expect(dashboard).toBeAttached({ timeout: MINUTE_2 })
  await expect(dashboard).toHaveAttribute('src', DASHBOARD_URL)
})

test('while the popup is open, Generate is disabled and Close has the focus', async () => {
  const { page } = session
  await generateButton(page).click()
  await expect(dashboardDialog(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close dashboard' })).toBeFocused()
  await expect(generateButton(page)).toBeDisabled()
})

test('the × button closes the popup and keeps the form values', async () => {
  const { page } = session
  await generateButton(page).click()
  await expect(page.locator('iframe[title="Wizard analysis dashboard"]')).toBeAttached({ timeout: MINUTE_2 })
  await page.getByRole('button', { name: 'Close dashboard' }).click()
  await expect(dashboardDialog(page)).toHaveCount(0)
  // #131: labels without the colon; Condition 1 is a dropdown field (combobox).
  await expect(form.getByRole('textbox', { name: 'Age Range *' })).toHaveValue('>=18')
  await expect(form.getByRole('combobox', { name: 'Condition 1 *' })).toHaveValue(/Acute bronchitis/)
  await expect(generateButton(page)).toBeEnabled()
})

test('Escape closes the popup once it is loading the dashboard', async () => {
  const { page } = session
  await generateButton(page).click()
  await expect(page.locator('iframe[title="Wizard analysis dashboard"]')).toBeAttached({ timeout: MINUTE_2 })
  await page.keyboard.press('Escape')
  await expect(dashboardDialog(page)).toHaveCount(0)
})

test('Enter on the Generate button opens the popup', async () => {
  const { page } = session
  await generateButton(page).focus()
  await page.keyboard.press('Enter')
  await expect(dashboardDialog(page)).toBeVisible()
})

test('never goes to the retired Researcher portal', async () => {
  const { page } = session
  const visited: string[] = []
  const onRequest = (request: { url: () => string }) => visited.push(request.url())
  page.on('request', onRequest)
  try {
    await generateButton(page).click()
    await expect(page.locator('iframe[title="Wizard analysis dashboard"]')).toBeAttached({ timeout: MINUTE_2 })
    await page.getByRole('button', { name: 'Close dashboard' }).click()
    await form.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(/\/atlas\//)
    expect(visited.filter(url => url.includes('/d2e/portal/researcher'))).toEqual([])
  } finally {
    page.off('request', onRequest)
  }
})
