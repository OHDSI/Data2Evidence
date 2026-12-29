import { test, expect } from '../fixtures'

// The portal has no public pages: a signed-out browser goes to sign-in from
// any portal path and never calls the anonymous dataset/config endpoints.
const PATHS = ['/d2e/portal/', '/d2e/portal/public', '/d2e/portal/public/information']
const PUBLIC_API = /\/system-portal\/(dataset\/public|config\/public)\//

for (const path of PATHS) {
  test(`signed out, ${path} goes to sign-in`, async ({ page }) => {
    const publicCalls: string[] = []
    page.on('request', request => {
      if (PUBLIC_API.test(request.url())) publicCalls.push(request.url())
    })

    // The portal redirects straight away, which can abort the first navigation.
    try {
      await page.goto(path, { waitUntil: 'commit' })
    } catch (error) {
      const redirected =
        error instanceof Error &&
        (error.message.includes('ERR_ABORTED') || error.message.includes('interrupted by another navigation'))
      if (!redirected) throw error
    }

    await expect(page.locator('input[name="identifier"]')).toBeVisible()
    expect(publicCalls).toEqual([])
  })
}
