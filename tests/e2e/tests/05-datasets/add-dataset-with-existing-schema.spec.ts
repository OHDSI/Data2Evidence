import { expect, openAdminPortalFromAtlas, test, selectDemoDatabase } from '../fixtures'
import { MINUTE_2 } from '../const'

const TEST_NAME = 'add-dataset-with-existing-schema'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)
const randomString = Math.random().toString(36).substring(2, 10)

test(TEST_NAME, async ({ page, target }) => {
  test.setTimeout(360 * 1000)
  // Sign in
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()

  const datasetNewSchema = 'New automated test dataset 1'
  const datasetNewCacheSchema = 'New automated test cache dataset 1'
  const datasetExistingSchema = 'New automated test dataset 2'
  const datasetExistingCacheSchema = 'New automated test cache dataset 2'

  // Switch to admin portal
  await openAdminPortalFromAtlas(page)

  // Cleanup if the datasets already exist
  await page.getByRole('link', { name: 'Data sources' }).click()
  await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
  await expect(page.locator('tr', { hasText: 'Demo dataset' }).first()).toBeVisible()
  for (const dataset of [datasetNewSchema, datasetNewCacheSchema, datasetExistingSchema, datasetExistingCacheSchema]) {
    const datasetRow = page.locator('tr', { hasText: `${dataset}` }).first()
    if (await datasetRow.isVisible()) {
      await datasetRow.getByRole('button', { name: 'Actions' }).click()
      await page.getByRole('menuitem', { name: 'Delete data source' }).click()
      // Enter dataset name to confirm deletion
      await page.getByRole('textbox', { name: 'Enter dataset name to confirm' }).fill(dataset)
      await page.getByRole('button', { name: 'Yes, delete' }).click()
      await page.reload()
      await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
    }
  }

  // The demo CDM schema name depends on the database: demo_cdm on Postgres, CDM_DEMOHANA_<timestamp> on HANA.
  const demoSchemaName = (
    await page.getByRole('row', { name: /Demo dataset/ }).first().locator('.d2e-ds__copy.d2e-ds__trunc').first().textContent()
  )?.trim()
  expect(demoSchemaName).toBeTruthy()

  async function createComplete() {
    // Wait for job container to stabilize before navigating to Jobs page
    await page.waitForTimeout(5000)
    await page.getByRole('link', { name: 'Jobs' }).click()
    const entry = page
      .locator('.flow-run-list-item')
      .filter({ has: page.locator(`a:text("${target.cdmPlugin}")`) })
      .first()
    const stateBadge = entry.locator('.state-badge')
    await expect(stateBadge).toHaveText('Completed', { timeout: 720000 })
    await page.getByRole('link', { name: 'Data sources' }).click()
    // Wait for table to load
    await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
  }

  // Add new dataset
  await page.getByRole('link', { name: 'Data sources' }).click()
  await page.getByRole('button', { name: 'Add data source' }).click()
  await page.getByRole('textbox', { name: 'Data source name' }).fill(datasetNewSchema)
  await page.getByRole('textbox', { name: 'Data source summary' }).fill(datasetNewSchema)
  await page.getByRole('combobox', { name: 'Data source category' }).click()
  await page.getByRole('option', { name: 'OMOP', exact: true }).click()
  await page.getByRole('radio', { name: 'Create new schema' }).check()
  await selectDemoDatabase(page)
  // Uncheck the "Use default result schema name" checkbox to enable custom input
  await page.getByRole('checkbox', { name: /use default result schema name/i }).uncheck()
  await page.getByRole('textbox', { name: 'Result Schema Name' }).fill(`result_schema_${randomString}`)
  await page.getByRole('combobox', { name: 'Data model option', exact: true }).click()
  await page.getByRole('option', { name: `omop5-4 [${target.cdmPlugin}]` }).click()
  await page.getByRole('combobox', { name: 'Data exploration configuration' }).click()
  await page.getByRole('option', { name: target.paConfigName, exact: true }).click()
  await page.getByRole('textbox', { name: 'Data source code' }).fill(`${randomString}1`)
  await page.getByRole('dialog', { name: 'Add data source' }).getByRole('button', { name: 'Add data source' }).click()
  // Close the "Dataset Created" notification dialog
  await page.getByRole('button', { name: 'Close', exact: true }).click({ timeout: MINUTE_2 })
  // Wait for table to load first
  await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
  // Wait for parent dataset to appear in the table (with parent-child structure, use row locators)
  await expect(page.locator('tr', { hasText: datasetNewSchema }).first()).toBeVisible({ timeout: MINUTE_2 })

  // Wait for schema to be created in the database
  await createComplete()

  // webapi-managed datasets render as a single row; no separate cache child row.

  // Delete the dataset (webapi-managed, single row — no child cleanup required).
  await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
  const newSchemaRow = page.locator('tr', { hasText: datasetNewSchema }).first()
  await expect(newSchemaRow).toBeVisible()
  await newSchemaRow.getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete data source' }).click()
  // Enter dataset name to confirm deletion
  await page.getByRole('textbox', { name: 'Enter dataset name to confirm' }).fill(datasetNewSchema)
  await page.getByRole('button', { name: 'Yes, delete' }).click()

  // Add dataset with existing schema
  await page.getByRole('button', { name: 'Add data source' }).click()
  await page.getByRole('textbox', { name: 'Data source name' }).fill(datasetExistingSchema)
  await page.getByRole('textbox', { name: 'Data source summary' }).fill(datasetExistingSchema)
  await page.getByRole('combobox', { name: 'Data source category' }).click()
  await page.getByRole('option', { name: 'OMOP', exact: true }).click()
  await page.getByRole('radio', { name: 'Use existing schema' }).check()
  await selectDemoDatabase(page)
  await page.getByRole('textbox', { name: 'Schema name', exact: true }).fill(demoSchemaName!)
  // Uncheck the "Use default result schema name" checkbox to enable custom input
  await page.getByRole('checkbox', { name: /use default result schema name/i }).uncheck()
  await page.getByRole('textbox', { name: 'Result Schema Name' }).fill(`result_schema_${randomString}`)
  await page.getByRole('combobox', { name: 'Data model option', exact: true }).click()
  await expect(page.getByRole('option', { name: `omop5-3 [${target.cdmPlugin}]` })).toBeVisible()
  await page.getByRole('option', { name: `omop5-3 [${target.cdmPlugin}]` }).click()
  await page.getByRole('combobox', { name: 'Data exploration configuration' }).click()
  await page.getByRole('option', { name: target.paConfigName, exact: true }).click()
  await page.getByRole('textbox', { name: 'Data source code' }).fill(`${randomString}2`)
  await page.getByRole('dialog', { name: 'Add data source' }).getByRole('button', { name: 'Add data source' }).click()
  // Close the "Dataset Created" notification dialog
  await page.getByRole('button', { name: 'Close', exact: true }).click({ timeout: MINUTE_2 })
  // Wait for table to load and dataset to appear (single row for webapi-managed)
  await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
  await expect(page.locator('tr', { hasText: datasetExistingSchema }).first()).toBeVisible()

  // Clean up
  await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()
  const existingSchemaRow = page.locator('tr', { hasText: datasetExistingSchema }).first()
  await expect(existingSchemaRow).toBeVisible()
  await existingSchemaRow.getByRole('button', { name: 'Actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete data source' }).click()
  // Enter dataset name to confirm deletion
  await page.getByRole('textbox', { name: 'Enter dataset name to confirm' }).fill(datasetExistingSchema)
  await page.getByRole('button', { name: 'Yes, delete' }).click()
})
