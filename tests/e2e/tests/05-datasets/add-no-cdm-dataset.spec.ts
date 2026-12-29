import { expect, openAdminPortalFromAtlas, test } from '../fixtures'
import { MINUTE_2 } from '../const'
const TEST_NAME = 'add-no-cdm-dataset'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)
const randomString = Math.random().toString(36).substring(2, 10)

test(TEST_NAME, async ({ page }) => {
  // Sign in
  await page.goto('/d2e/portal')
  const loginButton = page.getByRole('button', { name: 'Login' })
  if (await loginButton.isVisible().catch(() => false)) {
    await loginButton.click()
  }
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()

  const datasetName = 'New automated test No CDM dataset'
  const datasetCode = `nocdm${randomString}`
  const noCdmTab = page.getByRole('tab', { name: 'No CDM data source' })

  await openAdminPortalFromAtlas(page)

  // Cleanup if the dataset already exists
  await page.getByRole('link', { name: 'Data sources' }).click()
  await expect(page.locator('tr', { hasText: 'Demo dataset' }).first()).toBeVisible()
  await noCdmTab.click()
  const leftoverRow = page.locator('tr', { hasText: datasetName }).first()
  while (await leftoverRow.isVisible()) {
    await leftoverRow.getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: 'Delete data source' }).click()
    await page.getByRole('textbox', { name: 'Enter dataset name to confirm' }).fill(datasetName)
    await page.getByRole('button', { name: 'Yes, delete' }).click()
    await page.reload()
    await expect(page.locator('tr', { hasText: 'Demo dataset' }).first()).toBeVisible()
    await noCdmTab.click()
  }

  // Add a No CDM data source: only name, summary and code, no database or schema fields
  await page.getByRole('button', { name: 'Add data source' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add data source' })
  await dialog.getByRole('textbox', { name: 'Data source name' }).fill(datasetName)
  await dialog.getByRole('textbox', { name: 'Data source summary' }).fill(datasetName)
  await dialog.getByRole('combobox', { name: 'Data source category' }).click()
  await page.getByRole('option', { name: 'No CDM', exact: true }).click()
  await expect(dialog.getByText('No configuration needed for No CDM data source.')).toBeVisible()
  await expect(dialog.getByRole('combobox', { name: 'Database', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('combobox', { name: 'Data model option', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: 'Schema name' })).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: 'Result schema name' })).toHaveCount(0)
  await dialog.getByRole('textbox', { name: 'Data source code' }).fill(datasetCode)
  await dialog.getByRole('button', { name: 'Add data source' }).click()
  await expect(page.getByText(`Data source ${datasetName} has been created successfully.`)).toBeVisible()
  await page.getByTestId('dialog-close').click()

  // It is listed in the No CDM tab with its code, and not in the OMOP tab
  await page.reload()
  await expect(page.locator('tr', { hasText: 'Demo dataset' }).first()).toBeVisible()
  await expect(page.locator('tr', { hasText: datasetName })).toHaveCount(0)
  await noCdmTab.click()
  const noCdmRow = page.locator('tr', { hasText: datasetName }).first()
  await expect(noCdmRow).toBeVisible({ timeout: MINUTE_2 })
  await expect(noCdmRow).toContainText(datasetCode)

  // The designed No CDM actions, in order, and no CDM operations
  await noCdmRow.getByRole('button', { name: 'Actions' }).click()
  await expect(page.getByRole('menuitem')).toHaveText([
    'Upload data quality',
    'Upload data characterization',
    'Update data source',
    'View source info',
    'Update permissions',
    'View resources',
    'Manage dashboard',
    'Delete data source',
  ])
  await expect(page.getByRole('menuitem', { name: 'Run data quality' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Update cache' })).toHaveCount(0)

  // Clean up: delete the new data source
  await page.getByRole('menuitem', { name: 'Delete data source' }).click()
  await page.getByRole('textbox', { name: 'Enter dataset name to confirm' }).fill(datasetName)
  await page.getByRole('button', { name: 'Yes, delete' }).click()
  await expect(page.locator('tr', { hasText: datasetName })).toHaveCount(0, { timeout: MINUTE_2 })
})
