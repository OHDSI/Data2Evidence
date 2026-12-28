import {
  test,
  expect,
  acceptAtlasLicense,
  openAdminPortalFromAtlas,
  openPortalUserMenu,
  resetPortalSession,
  signOut
} from '../fixtures'

const TEST_NAME = 'change-password'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

test(TEST_NAME, async ({ page }) => {
  // Sign in
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/atlas\//)
  await page.getByRole('button', { name: /admin/i }).waitFor({ state: 'visible' })

  // Switch to admin portal
  await openAdminPortalFromAtlas(page)

  // Change to new password
  await page
    .getByRole('row', { name: 'admin Viewer Admin User Admin' })
    .getByRole('button', { name: 'Actions' })
    .click()
  await page.getByRole('menuitem', { name: 'Change password' }).click()
  await page.getByRole('textbox', { name: 'Password' }).fill('Newpassword12345')
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(page.getByTestId('alert-message')).toContainText('admin password has been updated successfully')
  await expect(page.getByTestId('dialog-title')).toBeHidden()
  await openPortalUserMenu(page)
  await page.getByRole('menuitem', { name: 'My account' }).click()
  await acceptAtlasLicense(page)
  await expect(page).toHaveURL(/\/atlas\/#\/plugins\/account\/details/)
  await expect(page.getByRole('heading', { name: 'Account details' })).toBeVisible()

  // Verify by signing in again after logout.
  await signOut(page)
  await resetPortalSession(page)
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Newpassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/atlas\//)
  await openAdminPortalFromAtlas(page)
  await page
    .getByRole('row', { name: 'admin Viewer Admin User Admin' })
    .getByRole('button', { name: 'Actions' })
    .click()
  await page.getByRole('menuitem', { name: 'Change password' }).click()
  await page.getByRole('textbox', { name: 'Password' }).fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Change' }).click()
  await expect(page.getByTestId('alert-message')).toContainText('admin password has been updated successfully')
  await expect(page.getByTestId('dialog-title')).toBeHidden()
})
