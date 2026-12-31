import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'

// The portal has no public pages. Signed out, its root (where sign-out lands)
// goes to Atlas's data source catalogue when a dataset is public, else to sign-in;
// any other portal path goes to sign-in and never calls the anonymous endpoints.
const PUBLIC_API = /\/system-portal\/(dataset\/public|config\/public)\//

// The portal redirects straight away, which can abort the first navigation.
async function open(page: Page, path: string) {
  try {
    await page.goto(path, { waitUntil: 'commit' })
  } catch (error) {
    const redirected =
      error instanceof Error &&
      (error.message.includes('ERR_ABORTED') || error.message.includes('interrupted by another navigation'))
    if (!redirected) throw error
  }
}

test('signed out, the portal root goes to the Atlas catalogue, or to sign-in when nothing is public', async ({
  page,
}) => {
  // Counts only the dataset types Atlas's catalogue shows.
  const response = await page.request.get('/d2e/system-portal/dataset/public/list')
  const datasets = (await response.json()) as { type?: string; schemaOption?: string }[]
  const hasPublic = datasets.some(
    d => d.type === 'webapi' || (d.type ?? '').startsWith('hana') || d.schemaOption === 'no_cdm'
  )
  await open(page, '/d2e/portal/')
  if (hasPublic) {
    await expect(page).toHaveURL(/\/atlas\/#\/plugins\/datasources\/?$/)
    await expect(page.getByTestId('ds-card').first()).toBeVisible()
  } else {
    await expect(page.locator('input[name="identifier"]')).toBeVisible()
  }
})

for (const path of ['/d2e/portal/public', '/d2e/portal/public/information']) {
  test(`signed out, ${path} goes to sign-in`, async ({ page }) => {
    const publicCalls: string[] = []
    page.on('request', request => {
      if (PUBLIC_API.test(request.url())) publicCalls.push(request.url())
    })
    await open(page, path)
    await expect(page.locator('input[name="identifier"]')).toBeVisible()
    expect(publicCalls).toEqual([])
  })
}
