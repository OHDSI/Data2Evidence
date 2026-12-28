import { test, expect } from '../fixtures'
import type { Page, Route } from '@playwright/test'
import { COMMON_WIZARD_IDS, ON_HANA, openWizardList, openWizardSession, type WizardSession } from './wizard-helpers'

/**
 * data2evidence/project#156: the Wizard as its own Atlas menu page, as the Helm chart's Atlas config
 * (charts/d2e-services/files/atlas-plugins.json, OHDSI/Data2Evidence#3852) shows it. Inside Analysis,
 * Atlas's page supplies the page padding and the white card; as its own page the wizard draws them.
 * The look is checked by screenshots. Playwright's screenshots hide scroll bars, so the one scroll bar
 * on the form is checked by measuring what scrolls.
 * #156: the React wizard has no page padding or card here (the content sits against the window edge),
 * so the own-page tests fail on React by design.
 */

let session: WizardSession

const OWN_PAGE_URL = '/atlas/#/plugins/wizards/'
const ANALYSIS_TAB_URL = '/atlas/#/analysis/x/wizards/wizards'
const VIEWPORT = { width: 1440, height: 900 }

async function serveHelmAtlasConfig(page: Page) {
  await page.route('**/atlas/config/plugins.json', async (route: Route) => {
    const response = await route.fetch()
    const config = await response.json()
    const wizards = config.plugins.find((plugin: { id: string }) => plugin.id === 'wizards')
    wizards.mountPoints = []
    wizards.menuItems = [
      { id: 'wizards.main', name: 'Wizard', route: '/plugins/wizards/', icon: 'mdi-auto-fix', order: 50 }
    ]
    const navigation = (config.settings.navigation ??= {})
    navigation.disabledCoreItems = [...new Set([...(navigation.disabledCoreItems ?? []), 'cohorts', 'analysis'])]
    await route.fulfill({ response, json: config })
  })
}

async function openOwnPageList(page: Page) {
  await page.goto(OWN_PAGE_URL)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Select Calculate Incidence wizard' })).toBeVisible({
    timeout: 60000
  })
}

const formShell = (page: Page) =>
  page
    .locator('main')
    .filter({ has: page.getByRole('form', { name: 'Calculate Incidence form' }) })
    .last()
    .locator('xpath=..')

async function openForm(page: Page) {
  await page.getByRole('button', { name: 'Select Calculate Incidence wizard' }).click()
  await expect(page.getByRole('form', { name: 'Calculate Incidence form' })).toBeVisible()
  await page.mouse.move(0, 0)
}

test.beforeAll(async ({ browser }) => {
  session = await openWizardSession(browser, COMMON_WIZARD_IDS)
  await session.page.setViewportSize(VIEWPORT)
})

test.afterAll(async () => {
  await session?.close()
})

test.afterEach(async () => {
  await session.page.unrouteAll({ behavior: 'ignoreErrors' })
  await session.page.setViewportSize(VIEWPORT)
})

test.describe('as its own Atlas page (Helm chart config)', () => {
  test.beforeEach(async () => {
    await serveHelmAtlasConfig(session.page)
  })

  test('the wizard list sits in a white card with page margins', async () => {
    test.skip(ON_HANA, 'The screenshot shows the Postgres wizard descriptions')
    const { page } = session
    await openOwnPageList(page)
    await expect(page).toHaveScreenshot()
  })

  test('the form sits in a white card with page margins', async () => {
    test.skip(ON_HANA, 'The screenshot is of the Postgres form, where Age Range is required')
    const { page } = session
    await openOwnPageList(page)
    await openForm(page)
    const height = await formShell(page).evaluate(shell =>
      Math.ceil(shell.getBoundingClientRect().top + shell.scrollHeight)
    )
    await page.setViewportSize({ width: VIEWPORT.width, height })
    await expect.poll(() => formShell(page).evaluate(shell => shell.scrollHeight <= shell.clientHeight)).toBe(true)
    await expect(page).toHaveScreenshot()
  })

  test('on the form, only the wizard scrolls', async () => {
    const { page } = session
    await openOwnPageList(page)
    await openForm(page)
    const wizardScrolls = () => formShell(page).evaluate(shell => shell.scrollHeight > shell.clientHeight)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const root = document.scrollingElement!
          return root.scrollHeight <= root.clientHeight
        })
      )
      .toBe(true)
    expect(await wizardScrolls()).toBe(true)
  })
})

test('inside Analysis, the wizard list looks as before', async () => {
  test.skip(ON_HANA, 'The screenshot shows the Postgres wizard descriptions')
  const { page } = session
  await openWizardList(page)
  expect(page.url()).toContain(ANALYSIS_TAB_URL.replace('/atlas/', ''))
  await page.mouse.move(0, 0)
  await expect(page).toHaveScreenshot({ fullPage: true })
})
