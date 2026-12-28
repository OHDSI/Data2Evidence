import type { Page } from '@playwright/test'
import { test, expect, openAdminPortalFromAtlas, openAtlasAccount, resetPortalSession, signOut } from '../fixtures'

const TEST_NAME = 'Change Password and Logout'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

// Every later spec signs in as admin with ORIGINAL_PASSWORD, so this test must
// always leave it in place — even when a step fails half-way. The account page
// needs a special character, which ORIGINAL_PASSWORD lacks, so it is restored
// from the admin portal.
const ORIGINAL_PASSWORD = 'Updatepassword12345'
const TEMP_PASSWORD = 'Updatepassword123456!'

const passwordDialog = (page: Page) => page.getByRole('dialog', { name: 'Change password' })

async function signIn(page: Page, password: string) {
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/atlas\//)
}

async function restoreOriginalPassword(page: Page) {
  await openAdminPortalFromAtlas(page)
  await page
    .getByRole('row', { name: 'admin Viewer Admin User Admin' })
    .getByRole('button', { name: 'Actions' })
    .click()
  await page.getByRole('menuitem', { name: 'Change password' }).click()
  await page.getByRole('textbox', { name: 'Password' }).fill(ORIGINAL_PASSWORD)
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(page.getByTestId('alert-message')).toContainText('admin password has been updated successfully')
}

test(TEST_NAME, async ({ page }) => {
  let passwordChanged = false
  try {
    await page.goto('/d2e/portal')
    await page.locator('input[name="identifier"]').fill('admin')
    await page.locator('input[name="password"]').fill(ORIGINAL_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await openAtlasAccount(page)
    await expect(page.locator('.account')).toContainText('admin')
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(passwordDialog(page)).toBeVisible()
    await page.getByRole('textbox', { name: 'Old password' }).fill(ORIGINAL_PASSWORD)
    await page.getByRole('button', { name: 'Generate' }).click()
    await expect(page.getByRole('textbox', { name: 'New password' })).not.toHaveValue('')
    await page.getByRole('textbox', { name: 'New password' }).fill(TEMP_PASSWORD)
    await page.getByRole('button', { name: 'Hide password' }).click()
    await passwordDialog(page).getByRole('button', { name: 'Change password' }).click()
    passwordChanged = true
    await expect(passwordDialog(page)).toBeHidden()
    await expect(page.getByText('Your password has been updated successfully')).toBeVisible()

    // Logout starts a redirect; a bare page.reload() here races it and aborts
    // (net::ERR_ABORTED). resetPortalSession waits for the sign-in form instead.
    await signOut(page)
    await resetPortalSession(page)
    await signIn(page, TEMP_PASSWORD)

    await restoreOriginalPassword(page)
    passwordChanged = false
    await signOut(page)
    await expect.soft(page).toHaveScreenshot({ maxDiffPixelRatio: 0.05 })
  } finally {
    if (passwordChanged) {
      // Restore so one failure here does not fail every later admin sign-in.
      try {
        await resetPortalSession(page)
        await signIn(page, TEMP_PASSWORD)
        await restoreOriginalPassword(page)
      } catch (restoreError) {
        console.error(`[${TEST_NAME}] could not restore admin password:`, restoreError)
      }
    }
  }
})
