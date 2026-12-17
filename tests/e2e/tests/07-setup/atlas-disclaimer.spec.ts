import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'

async function signInToAtlas(page: Page, enabled: () => boolean) {
  await page.route('**/system-portal/config/types?*', route => {
    const types = new URL(route.request().url()).searchParams.get('types')
    if (!types?.includes('disclaimer')) return route.continue()
    return route.fulfill({
      json: {
        'disclaimer-display': enabled() ? '1' : '0',
        disclaimer: 'Read **these terms**. <script>alert(1)</script>'
      }
    })
  })

  await page.goto('/atlas/')
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('Atlas uses the configured D2E disclaimer for the portal session', async ({ page }) => {
  // Exercise audit opt-in without writing test decisions to the deployment's audit log.
  await page.route('**/d2e/portal/env.js', route => {
    if (!new URL(route.request().frame().url()).pathname.startsWith('/atlas/')) return route.continue()
    return route.fulfill({
      contentType: 'application/javascript',
      body: 'window.ENV_DATA = { REACT_APP_LOG_DISCLAIMER: "true" }'
    })
  })
  await page.route('**/system-portal/audit/log', route => route.fulfill({ status: 204 }))
  let enabled = true
  await signInToAtlas(page, () => enabled)

  const disclaimer = page.getByRole('dialog', { name: 'Disclaimer', exact: true })
  const license = page.getByRole('dialog', { name: 'License Agreement' })
  const atlas = page.getByText('Data Exploration', { exact: true }).first()
  await expect(disclaimer.locator('strong')).toHaveText('these terms')
  await expect(disclaimer.locator('script')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(disclaimer).toBeVisible()
  const audit = page.waitForRequest('**/system-portal/audit/log')
  await disclaimer.getByRole('button', { name: 'Accept' }).click()
  expect((await audit).postDataJSON()).toEqual({ response: 'ACCEPTED' })
  await expect(atlas).toBeVisible()
  await expect(license).toBeHidden()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('disclaimer-accepted'))).toBe('true')

  await page.reload()
  await expect(atlas).toBeVisible()
  await expect(disclaimer).toBeHidden()
  await expect(license).toBeHidden()

  // D2E acceptance must not be recorded as acceptance of the Atlas license.
  enabled = false
  await page.reload()
  await expect(license).toBeVisible()
  await expect(disclaimer).toBeHidden()
})

test('Declining the D2E disclaimer signs out a direct Atlas login', async ({ page }) => {
  await signInToAtlas(page, () => true)
  const disclaimer = page.getByRole('dialog', { name: 'Disclaimer', exact: true })
  await disclaimer.getByRole('button', { name: 'Logout' }).click()
  await expect(page.locator('input[name="identifier"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('bearerToken'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('disclaimer-accepted'))).toBeNull()
})
