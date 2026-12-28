import { test, expect, openAdminPortalFromAtlas } from '../fixtures'
import { signInAsAdmin } from '../pa-chart-types'

test('ETL bookmarks keep editor context across portals', async ({ page }) => {
  await signInAsAdmin(page)
  await openAdminPortalFromAtlas(page)
  for (const [bookmark, expected] of [
    ['/systemadmin/etl', '/etl/flow?from=bookmark&source=admin#editor'],
    ['/etl/etl', '/etl/flow?from=bookmark#editor'],
    ['/etl', '/etl/flow?from=bookmark#editor'],
  ]) {
    const origin = new URL(page.url()).origin
    await page.goto(origin + '/d2e/portal' + bookmark + '?from=bookmark#editor')
    await expect(page).toHaveURL(origin + expected)
    await expect(page.getByRole('link', { name: 'Admin', exact: true })).toBeVisible()
  }
})
