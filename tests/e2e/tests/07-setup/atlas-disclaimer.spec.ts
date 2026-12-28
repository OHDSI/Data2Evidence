import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'

async function signInToAtlas(page: Page, enabled: () => boolean, source?: () => string) {
  await page.route('**/system-portal/config/types?*', route => {
    const types = new URL(route.request().url()).searchParams.get('types')
    if (!types?.includes('disclaimer')) return route.continue()
    return route.fulfill({
      json: {
        'disclaimer-display': enabled() ? '1' : '0',
        ...(source && { 'disclaimer-source': source() }),
        disclaimer: 'Read **these terms**. <script>alert(1)</script>'
      }
    })
  })

  await page.goto('/atlas/')
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

async function mockAudit(page: Page) {
  // Exercise audit opt-in without writing test decisions to the deployment's audit log.
  await page.route('**/d2e/portal/env.js', route => {
    if (!new URL(route.request().frame().url()).pathname.startsWith('/atlas/')) return route.continue()
    return route.fulfill({
      contentType: 'application/javascript',
      body: 'window.ENV_DATA = { REACT_APP_LOG_DISCLAIMER: "true" }'
    })
  })
  await page.route('**/system-portal/audit/log', route => route.fulfill({ status: 204 }))
}

async function decideAfterRefresh(page: Page, button: Locator, response: 'ACCEPTED' | 'DECLINED') {
  const audit = page.waitForRequest('**/system-portal/audit/log')
  // Simulate token-keeper rotating the token while the dialog is open. Limit
  // the test value to the synchronous click so other requests use the real token.
  await button.evaluate((element: HTMLButtonElement) => {
    const original = localStorage.getItem('bearerToken')!
    try {
      localStorage.setItem('bearerToken', 'rotated-test-token')
      element.click()
    } finally {
      localStorage.setItem('bearerToken', original)
    }
  })
  const request = await audit
  expect(request.postDataJSON()).toEqual({ response })
  expect(request.headers().authorization === 'Bearer rotated-test-token').toBe(true)
}

test('Atlas uses the configured D2E disclaimer for the portal session', async ({ page }) => {
  await mockAudit(page)
  let enabled = true
  await signInToAtlas(page, () => enabled)

  const disclaimer = page.locator('#d2e-disclaimer')
  const license = page.getByRole('dialog', { name: 'License Agreement' }).and(page.locator(':not(#d2e-disclaimer)'))
  const atlas = page.getByText('Data Exploration', { exact: true }).first()
  await expect(disclaimer.locator('strong')).toHaveText('these terms')
  await expect(disclaimer.locator('script')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(disclaimer).toBeVisible()
  await decideAfterRefresh(page, disclaimer.getByRole('button', { name: 'Accept' }), 'ACCEPTED')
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
  await mockAudit(page)
  await signInToAtlas(page, () => true)
  const disclaimer = page.locator('#d2e-disclaimer')
  await decideAfterRefresh(page, disclaimer.getByRole('button', { name: 'Reject' }), 'DECLINED')
  await expect(page.locator('input[name="identifier"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('bearerToken'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('disclaimer-accepted'))).toBeNull()
})

test('The ATLAS source shows or hides the Atlas license and ignores the custom text', async ({ page }) => {
  let enabled = true
  await signInToAtlas(page, () => enabled, () => 'atlas')
  const disclaimer = page.locator('#d2e-disclaimer')
  const license = page.getByRole('dialog', { name: 'License Agreement' }).and(page.locator(':not(#d2e-disclaimer)'))
  await expect(license).toBeVisible()
  await expect(disclaimer).toBeHidden()

  enabled = false
  await page.reload()
  await expect(page.getByText('Data Exploration', { exact: true }).first()).toBeVisible()
  await expect(license).toBeHidden()
  await expect(disclaimer).toBeHidden()
})
