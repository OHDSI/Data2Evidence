import { test, expect, openAdminPortalFromAtlas } from '../fixtures'

const TEST_NAME = 'webapi-create-datamart-option'

// UI-only: opens the Create data mart dialog on a WebAPI row and never submits.
test(TEST_NAME, async ({ page, target }) => {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await openAdminPortalFromAtlas(page)
  await page.getByRole('link', { name: 'Data sources' }).click()
  await expect(page.locator('.d2e-table tbody tr').first()).toBeVisible()

  // The demo dataset is a WebAPI dataset with its own results schema, on the target's database.
  const datasetRow = page.locator('tr', { hasText: 'Demo dataset' }).first()
  await datasetRow.getByRole('button', { name: 'Actions' }).click()
  const createDataMart = page.getByRole('menuitem', { name: 'Create data mart' })
  await expect(createDataMart).toBeVisible()
  if (!target.canCreateDataMart) {
    await expect(createDataMart).toBeDisabled()
    return
  }
  await expect(createDataMart).toBeEnabled()
  await createDataMart.click()

  const dialog = page.getByTestId('dialog')
  await expect(dialog.getByText('Table filter')).toBeVisible()
  await expect(dialog.getByText('Cohort filter')).toBeVisible()
  await expect(dialog.getByText('Date filter')).toBeVisible()

  // The only offered data mart type is webapi_datamart, the type the row is stored with.
  await dialog.getByRole('combobox', { name: 'webapi_datamart' }).click()
  const options = page.getByRole('option')
  await expect(options).toHaveCount(1)
  await expect(options.first()).toHaveText('webapi_datamart')
})
