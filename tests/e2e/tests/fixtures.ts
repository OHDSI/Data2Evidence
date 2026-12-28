import { test as base, expect, Page, BrowserContext, Locator } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { target as defaultTarget, type Target } from './target'

function passedFirstTry(testInfo: { status?: string; retry: number }) {
  return testInfo.status === 'passed' && testInfo.retry === 0
}

// Extend the base test to capture console logs, errors, and HAR
export const test = base.extend<{
  target: Target
  context: BrowserContext
  page: Page
}>({
  target: [defaultTarget, { option: true }],
  context: async ({ browser }, use, testInfo) => {
    const isGitHubActions = process.env.GITHUB_ACTIONS === 'true'
    const harPath = path.join(testInfo.outputDir, 'network.har')

    // Only record HAR when running locally (not in GitHub Actions)
    const context = await browser.newContext({
      ...(isGitHubActions ? {} : { recordHar: { path: harPath, mode: 'minimal' } }),
      ignoreHTTPSErrors: true
    })

    // Headless Chromium exposes showSaveFilePicker but has no dialog to show, so the picker rejects
    // like a user cancel and the export silently stops. Hide it so exports take the browser-download
    // fallback, which Playwright can observe via the 'download' event.
    await context.addInitScript(() => {
      Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
    })

    await use(context)

    // Close context to finalize HAR file
    await context.close()

    // Only process HAR file if we recorded it (local runs only)
    if (!isGitHubActions) {
      // Only keep HAR file if test failed
      if (testInfo.status === 'passed') {
        if (fs.existsSync(harPath)) {
          fs.unlinkSync(harPath)
        }
      } else {
        // Attach HAR to test report
        if (fs.existsSync(harPath)) {
          testInfo.attachments.push({
            name: 'network-har',
            path: harPath,
            contentType: 'application/json'
          })
        }
      }
    }
  },

  page: async ({ context }, use, testInfo) => {
    const page = await context.newPage()
    const logs: string[] = []

    // Capture all console messages
    page.on('console', msg => {
      const type = msg.type()
      const text = msg.text()
      const timestamp = new Date().toISOString()
      const logEntry = `[${timestamp}] [${type.toUpperCase()}] ${text}`
      logs.push(logEntry)
    })

    // Capture uncaught page errors
    page.on('pageerror', error => {
      const timestamp = new Date().toISOString()
      const logEntry = `[${timestamp}] [PAGE ERROR] ${error.message}\n${error.stack}`
      logs.push(logEntry)
    })

    // Capture request failures
    page.on('requestfailed', request => {
      const timestamp = new Date().toISOString()
      const failure = request.failure()
      const logEntry = `[${timestamp}] [REQUEST FAILED] ${request.method()} ${request.url()} - ${failure?.errorText || 'Unknown error'}`
      logs.push(logEntry)
    })

    // Patient-analytics calls: log every request sent and every response with its body.
    // A 200 can still carry an error payload, and a request that is never answered (or
    // never sent) only shows up when both sides are logged.
    const isAnalyticsCall = (url: string) => url.includes('/analytics-svc/')
    const shortUrl = (url: string) => (url.length > 300 ? `${url.slice(0, 300)}…` : url)
    page.on('request', request => {
      if (!isAnalyticsCall(request.url())) return
      logs.push(`[${new Date().toISOString()}] [ANALYTICS REQUEST] ${request.method()} ${shortUrl(request.url())}`)
    })
    page.on('response', async response => {
      if (!isAnalyticsCall(response.url())) return
      const timestamp = new Date().toISOString()
      let body: string
      try {
        body = (await response.text()).slice(0, 2000)
      } catch (error) {
        body = `<body unavailable: ${error instanceof Error ? error.message : error}>`
      }
      logs.push(
        `[${timestamp}] [ANALYTICS RESPONSE] ${response.status()} ${response.request().method()} ${shortUrl(response.url())}\n${body}`
      )
    })

    await use(page)

    // Skip saving logs if test passed on first try
    if (!passedFirstTry(testInfo)) {
      const outputDir = testInfo.outputDir
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true })
      }

      const logFile = path.join(outputDir, 'console-logs.txt')
      fs.writeFileSync(logFile, logs.join('\n'), 'utf-8')

      // Attach to test report
      testInfo.attachments.push({
        name: 'console-logs',
        path: logFile,
        contentType: 'text/plain'
      })
    }
  }
})

export { expect }

export async function resetPortalSession(page: Page) {
  await page.context().clearCookies()
  await page
    .evaluate(() => {
      localStorage.clear()
      sessionStorage.clear()
    })
    .catch(() => {})

  // The portal redirects to the login page straight away; depending on timing
  // that surfaces as ERR_ABORTED or as an interrupted navigation.
  try {
    await page.goto('/d2e/portal', { waitUntil: 'commit' })
  } catch (error) {
    const redirected =
      error instanceof Error &&
      (error.message.includes('ERR_ABORTED') || error.message.includes('interrupted by another navigation'))
    if (!redirected) throw error
  }

  const identifier = page.locator('input[name="identifier"]')
  try {
    await identifier.waitFor({ state: 'visible', timeout: 10000 })
  } catch {
    await page.reload()
    await identifier.waitFor({ state: 'visible' })
  }
}

export async function acceptAtlasLicense(page: Page) {
  const licenseDialog = page.getByRole('dialog', { name: 'License Agreement' })
  const acceptDisclaimer = licenseDialog.getByRole('button', { name: 'Accept', exact: true })
  try {
    await acceptDisclaimer.waitFor({ state: 'visible', timeout: 10000 })
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error
    // The license dialog is only shown on first use.
    return
  }
  await acceptDisclaimer.scrollIntoViewIfNeeded()
  await acceptDisclaimer.click()
  await licenseDialog.waitFor({ state: 'hidden' })
}

export async function openAtlasUserMenu(page: Page, username: string | RegExp = /admin/i) {
  await acceptAtlasLicense(page)
  await page.getByRole('button', { name: username }).click()
}

export async function openPortalUserMenu(page: Page) {
  await page.locator('.d2e-nav-user').last().click()
}

export async function openAtlasAccount(page: Page, username: string | RegExp = /admin/i) {
  const portalUser = page.locator('.d2e-nav-user').last()
  await portalUser
    .or(page.getByRole('button', { name: username }))
    .first()
    .waitFor({ state: 'visible' })
  if (await portalUser.isVisible()) {
    // Admin users may land directly in the portal shell after login.
    await portalUser.click()
    await page.getByRole('menuitem', { name: 'My account' }).click()
    await acceptAtlasLicense(page)
  } else {
    await openAtlasUserMenu(page, username)
    await page.getByTestId('account-menu-plugin:account:my-account').click()
  }
  await page.getByRole('heading', { name: 'Account details' }).waitFor({ state: 'visible' })
}

export async function openAdminPortalFromAtlas(page: Page, username: string | RegExp = /admin/i) {
  if (
    await page
      .getByRole('heading', { name: 'Users' })
      .isVisible()
      .catch(() => false)
  ) {
    // Admin users may land directly in the Admin portal after login.
    return
  }

  const goToAdminPortal = page.getByRole('button', { name: 'Go to admin portal' })
  // Already on the account page, where /admin/i would also match this button.
  if (!(await goToAdminPortal.isVisible().catch(() => false))) {
    await openAtlasAccount(page, username)
  }
  await goToAdminPortal.click()
  await page.getByRole('heading', { name: 'Users' }).waitFor({ state: 'visible' })
}

export async function openAtlasPortalFromAdmin(page: Page) {
  await openPortalUserMenu(page)
  await page.getByRole('menuitem', { name: 'My account' }).click()
  await acceptAtlasLicense(page)
  await page.getByRole('button', { name: 'Go to researcher portal' }).click()
  await page.getByRole('link', { name: 'Data Exploration' }).waitFor({ state: 'visible' })
}

// Atlas's own Sign Out does not end the D2E session, so sign out through the portal.
export async function signOut(page: Page) {
  await page.goto('/d2e/portal/logout')
}

/**
 * On the Data exploration configuration page, selects the target's data model and waits until its
 * configuration has loaded. Before that, the form shows every switch as off.
 */
export async function selectDataModelConfig(page: Page) {
  const loaded = page.waitForResponse(
    async (response) =>
      response.url().endsWith('/pa-config-svc/services/config.xsjs') &&
      !!response.request().postData()?.includes('"getAdminConfig"') &&
      (await response.json()).meta?.configName === defaultTarget.paConfigName,
    { timeout: 30000 }
  )
  await page.locator('[id="__xmlview0--dataModelConfigurationsCombo-arrow"]').click()
  await page.getByRole('option', { name: defaultTarget.dataModelConfigName, exact: true }).click()
  await loaded
}

/** In the Add data source dialog, selects the target's demo database; a HANA database also needs Type OMOP. */
export async function selectDemoDatabase(page: Page) {
  await page.getByRole('combobox', { name: 'Databases' }).click()
  await page.getByRole('option', { name: `${defaultTarget.databaseCode}-${defaultTarget.name}`, exact: true }).click()
  if (defaultTarget.name === 'hana') {
    await page.getByRole('combobox', { name: 'Type', exact: true }).click()
    await page.getByRole('option', { name: 'OMOP', exact: true }).click()
  }
}

export async function openAtlasDataset(page: Page, datasetName = 'Demo dataset') {
  await acceptAtlasLicense(page)

  const escapedName = datasetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const dataset = page.getByRole('button', {
    name: new RegExp(`^${escapedName}\\s+Have access.*Data source type:\\s+${defaultTarget.dataSourceType}`, 'i')
  })

  await dataset.waitFor({ state: 'visible' })

  for (const panelName of ['Close jobs panel', 'Close configuration panel']) {
    const closePanel = page.getByRole('button', { name: panelName })
    const box = await closePanel.boundingBox().catch(() => null)
    const viewport = page.viewportSize()
    const isInViewport =
      box &&
      viewport &&
      box.x < viewport.width &&
      box.x + box.width > 0 &&
      box.y < viewport.height &&
      box.y + box.height > 0
    if (isInViewport) {
      await closePanel.click()
      await expect(closePanel).not.toBeInViewport()
    }
  }

  await dataset.click()
  await page.getByRole('heading', { name: datasetName, exact: true }).waitFor({ state: 'visible' })
}

export async function openAtlasDataExploration(page: Page, datasetName = 'Demo dataset') {
  await acceptAtlasLicense(page)
  await page.getByRole('link', { name: 'Data Exploration' }).click()
  await page.getByTestId('explorations-page').waitFor({ state: 'visible' })
  const dataSource = page.getByTestId('explorations-datasource')
  await dataSource.waitFor({ state: 'visible' })
  // Atlas disables the switcher when only one datasource is available. When the
  // datasources plugin mounts before its auth context is ready it also labels that
  // one entry with the raw dataset id instead of its name, so don't assert on the
  // label either — there is nothing to switch to in both cases.
  const combobox = dataSource.getByRole('combobox', { name: 'Data source' })
  if (await combobox.isDisabled()) return
  // Vuetify fills the select after mount, so wait for a selection instead of
  // sampling it — reading too early reports "not selected" for the value that is
  // already there and sends us down the switch path for nothing.
  await expect(combobox).not.toHaveValue('')
  if ((await combobox.inputValue()) === datasetName) return
  // The rendered selection text sits on top of the input, so a click never lands.
  // The input carries role="combobox" and inputmode="none"; open it by keyboard.
  await combobox.press('Enter')
  await page.getByRole('option', { name: datasetName, exact: true }).click()
  await expect(combobox).toHaveValue(datasetName)
}

// Dataset cache rows render their own "Update" buttons (data-testid cache-update-<id>) on the same pages.
export function conceptSetUpdateButton(page: Page): Locator {
  return page
    .getByRole('button', { name: 'Update' })
    .and(page.locator(':not([data-testid^="cache-update-"])'))
}

/**
 * Call right after clicking Create in the concept set dialog. The dialog either closes by
 * itself or switches to Update mode; either way the new set ends up selected on the card.
 */
export async function finishConceptSetCreate(page: Page, card: Locator, conceptSetName: string) {
  const update = conceptSetUpdateButton(page)
  const chip = card.getByText(conceptSetName, { exact: true })
  await expect(update.or(chip).first()).toBeVisible()
  if (await update.isVisible()) {
    // Update can show for a moment before the dialog closes by itself, so Close may be gone.
    await page
      .getByRole('button', { name: 'Close', exact: true })
      .click({ timeout: 5000 })
      .catch(() => {})
    // Closing in Update mode may ask about unsaved changes.
    await page
      .getByRole('dialog', { name: 'Unsaved changes' })
      .getByRole('button', { name: 'Discard changes' })
      .click({ timeout: 5000 })
      .catch(() => {})
  }
  // Closing in Update mode sometimes drops the auto-selection; then pick the set from the card.
  const selected = await chip
    .waitFor({ state: 'visible', timeout: 10000 })
    .then(() => true)
    .catch(() => false)
  if (!selected) {
    const escapedName = conceptSetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    await card.getByText('All', { exact: true }).click()
    await card.getByPlaceholder('Enter search term').fill(conceptSetName)
    await card
      .getByRole('option', { name: new RegExp(`^${escapedName} - webapi:\\d+$`) })
      .first()
      .click()
  }
  await expect(chip).toBeVisible()
}

/** Deletes the concept set with this name, if a failed earlier try left one behind. */
export async function deleteConceptSetIfExists(page: Page, name: string) {
  await acceptAtlasLicense(page)
  const listed = page.waitForResponse(
    (response) => response.request().method() === 'GET' && response.url().endsWith('/WebAPI/conceptset')
  )
  await page.getByRole('link', { name: 'Concepts' }).click()
  await page.getByRole('tab', { name: 'Concept Sets' }).click()
  const response = await listed
  const { authorization } = await response.request().allHeaders()
  const conceptSets = (await response.json()) as { id: number; name: string }[]
  // Delete by id: the table has pages, so the row may not be visible.
  for (const { id } of conceptSets.filter((conceptSet) => conceptSet.name === name)) {
    const deleted = await page.request.delete(`/WebAPI/conceptset/${id}`, { headers: { authorization } })
    expect(deleted.ok(), `delete concept set "${name}"`).toBeTruthy()
  }
}

export async function getBearerToken(page: Page): Promise<string | undefined> {
  const cookieToken = (await page.context().cookies()).find(cookie => cookie.name === 'bearerToken')?.value
  const storageToken = await page.evaluate(() => {
    const oidcKey = Object.keys(sessionStorage).find(key => key.startsWith('oidc.default:'))
    if (oidcKey) {
      try {
        const token = JSON.parse(sessionStorage.getItem(oidcKey) || '{}')?.tokens?.accessToken
        if (token) return token as string
      } catch {
        // Fall through to the token Atlas stores after the portal-to-Atlas handoff.
      }
    }
    return localStorage.getItem('bearerToken') || sessionStorage.getItem('bearerToken')
  })
  return cookieToken || storageToken || undefined
}

export async function cleanupTestDataflows(page: Page, namePatterns: RegExp[]) {
  const bearerToken = await getBearerToken(page)
  if (!bearerToken) {
    throw new Error('Cannot clean up dataflows: bearer token is missing from cookies and web storage')
  }

  const headers = { authorization: `Bearer ${bearerToken}` }
  const response = await page.request.get('/d2e/jobplugins/dataflow/list', { headers })
  if (!response.ok()) {
    throw new Error(`Cannot clean up dataflows: list request returned ${response.status()}`)
  }

  const dataflows = (await response.json()) as { id: string; name: string }[]
  for (const dataflow of dataflows) {
    if (!namePatterns.some(pattern => pattern.test(dataflow.name))) continue
    const deleteResponse = await page.request.delete(`/d2e/jobplugins/dataflow/${dataflow.id}`, { headers })
    if (!deleteResponse.ok()) {
      throw new Error(`Cannot clean up dataflow "${dataflow.name}": delete returned ${deleteResponse.status()}`)
    }
  }
}
