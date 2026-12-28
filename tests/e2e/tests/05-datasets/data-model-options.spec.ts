import { test, expect, openAdminPortalFromAtlas, selectDemoDatabase } from '../fixtures'

const TEST_NAME = 'data-model-options'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

test(TEST_NAME, async ({ page, target }) => {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await openAdminPortalFromAtlas(page)
  await page.getByRole('link', { name: 'Data sources' }).click()
  await page.getByRole('button', { name: 'Add data source' }).click()
  await page.getByRole('combobox', { name: 'Data source category' }).click()
  await page.getByRole('option', { name: 'OMOP', exact: true }).click()
  await page.getByRole('radio', { name: 'Create new schema' }).check()
  await selectDemoDatabase(page)
  // WebAPI-managed is the only management mode; source/cache can't be chosen (#3688).
  const managementMode = page.getByRole('combobox', { name: 'Management mode' })
  if (target.managementMode) {
    await expect(managementMode).toHaveText(target.managementMode)
  } else {
    await expect(managementMode).toHaveCount(0)
  }
  await expect(page.getByRole('textbox', { name: 'Cache data source name' })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Data model option', exact: true }).click()
  const options = page.getByRole('option')
  await expect(page.getByRole('option', { name: `${target.dataSourceType} [${target.cdmPlugin}]` })).toBeVisible()
  await expect(options.filter({ hasText: /i2b2|medical-imaging|waveform/ })).toHaveCount(0)
  for (const name of await options.allTextContents()) {
    expect(name.toLowerCase()).toMatch(/^omop/)
  }
})
