import { test, expect, openAdminPortalFromAtlas } from '../fixtures'

const TEST_NAME = 'setup-feature-flags'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

test(TEST_NAME, async ({ page }) => {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await openAdminPortalFromAtlas(page)
  await page.getByRole('link', { name: 'Setup' }).click()
  await page
    .locator('div')
    .filter({ hasText: /^Feature flagsEnable \/ disable featureConfigure$/ })
    .getByTestId('button')
    .click()

  await expect(page.getByRole('heading', { name: 'Feature flags', level: 1 })).toBeVisible()
  for (const group of ['Data sources', 'Researcher portal', 'AI-powered features']) {
    await expect(page.getByRole('heading', { name: group, level: 2 })).toBeVisible()
  }
  // Flags that were removed.
  await expect(page.getByRole('switch', { name: 'Notebooks', exact: true })).toHaveCount(0)
  await expect(page.getByText('Notebooks', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'AI assistant', exact: true })).toHaveCount(0)

  const saveButton = page.getByRole('button', { name: 'Save changes' })
  const discardButton = page.getByRole('button', { name: 'Discard changes' })
  await expect(saveButton).toBeDisabled()
  await expect(discardButton).toBeDisabled()

  // Change one flag, save it, then save it back, checking that only that flag is sent each time.
  // Data source filter has no sub-features and is not one, so no toggle rule changes other flags.
  const flag = page.getByRole('switch', { name: 'Data source filter', exact: true })
  const wasEnabled = await flag.isChecked()

  const saveAndCapture = async () => {
    const request = page.waitForRequest(
      (req) => req.url().includes('/system-portal/feature') && req.method() === 'POST'
    )
    const response = page.waitForResponse(
      (res) => res.url().includes('/system-portal/feature') && res.request().method() === 'POST'
    )
    await saveButton.click()
    expect((await response).ok()).toBeTruthy()
    await expect(saveButton).toBeDisabled()
    return (await request).postDataJSON() as { features: { feature: string; isEnabled: boolean }[] }
  }

  await flag.click()
  await expect(saveButton).toBeEnabled()
  expect((await saveAndCapture()).features).toEqual([{ feature: 'datasetFilter', isEnabled: !wasEnabled }])

  await flag.click()
  expect((await saveAndCapture()).features).toEqual([{ feature: 'datasetFilter', isEnabled: wasEnabled }])
  if (wasEnabled) {
    await expect(flag).toBeChecked()
  } else {
    await expect(flag).not.toBeChecked()
  }

  // Discard puts an unsaved change back.
  await flag.click()
  await discardButton.click()
  await expect(saveButton).toBeDisabled()
  if (wasEnabled) {
    await expect(flag).toBeChecked()
  } else {
    await expect(flag).not.toBeChecked()
  }
})
