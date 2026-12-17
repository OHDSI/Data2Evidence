import * as fs from 'fs'
import * as path from 'path'
import { expect, acceptAtlasLicense, getBearerToken } from '../fixtures'
import type { Browser, Locator, Page, Route } from '@playwright/test'
import { MINUTE_1 } from '../const'

/**
 * Shared setup for the Atlas wizard tests (plugins/ui/apps/wizards, Analysis -> Wizard).
 *
 * The expected names and texts are those of the original React wizard, recorded on a clean stack on
 * 2026-12-16. A test that fails on the Vue port marks a difference from the original: record it and
 * fix the port, do not change the test to fit.
 *
 * Exception, decided 2026-12-17 (to be reviewed): where the original differs from the form field
 * design of data2evidence/project#131, the tests expect the #131 design, and each such place says
 * "#131". These are: labels inside the outlined field, without React's trailing colon ("Age Range *",
 * not "Age Range *:"); the typeahead fields (Gender, Ethnicity, Race, Condition 1-5) are dropdown
 * fields (combobox, with a chevron); the year pickers are the design system's select, named "From
 * year *" / "To year *"; and the list's data source picker is the design system's select.
 */

export const WIZARD_URL = '/atlas/#/analysis/x/wizards/wizards'

/**
 * Wizards come from the data exploration configuration of the dataset, and a clean stack has none.
 * Earlier specs can also move Demo dataset to another configuration. So put this copy of
 * plugins/ui/apps/wizards/wizards-config.json (kept equal to it by a wizards unit test) into whichever
 * configuration Demo dataset uses now, and return a function that puts the original back.
 */
const WIZARDS_CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, 'wizards-config.json'), 'utf8'))
const PA_CONFIG_SERVICE = '/d2e/pa-config-svc/services/config.xsjs'

async function loadWizardsIntoDemoDataset(page: Page): Promise<() => Promise<void>> {
  const token = await getBearerToken(page)
  if (!token) throw new Error('Cannot load the wizards: bearer token is missing')
  const headers = { authorization: `Bearer ${token}` }

  const datasets = await page.request.get('/d2e/system-portal/dataset/list?role=researcher', { headers })
  expect(datasets.ok(), `dataset list returned ${datasets.status()}`).toBe(true)
  const demo = ((await datasets.json()) as { studyDetail?: { name?: string }; paConfigId?: string }[]).find(
    dataset => dataset.studyDetail?.name === 'Demo dataset'
  )
  if (!demo?.paConfigId) throw new Error('Demo dataset or its data exploration configuration was not found')

  const current = await page.request.post(PA_CONFIG_SERVICE, {
    headers,
    data: { action: 'getAdminConfig', configId: demo.paConfigId, configVersion: 'A' }
  })
  expect(current.ok(), `getAdminConfig returned ${current.status()}`).toBe(true)
  const { config, meta } = await current.json()

  const activate = async (nextConfig: unknown) => {
    const response = await page.request.post(PA_CONFIG_SERVICE, {
      headers,
      data: {
        action: 'activate',
        configId: meta.configId,
        configName: meta.configName,
        dependentConfig: meta.dependentConfig,
        config: nextConfig
      }
    })
    const body = await response.json().catch(() => null)
    expect(
      response.ok() && body?.activated,
      `activate returned ${response.status()} ${JSON.stringify(body)}`
    ).toBeTruthy()
  }

  await activate({ ...config, wizardsConfig: WIZARDS_CONFIG })
  return () => activate(config)
}

export type WizardSession = { page: Page; close: () => Promise<void> }

/**
 * One signed-in page for a whole spec file, with the wizards loaded. Call `close` in afterAll: it puts
 * Demo dataset's configuration back and closes the page.
 */
export async function openWizardSession(browser: Browser): Promise<WizardSession> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Demo dataset').first()).toBeVisible({ timeout: MINUTE_1 })
  const restoreConfig = await loadWizardsIntoDemoDataset(page)
  // Accept Atlas's licence dialog before changing the route: while a Vuetify dialog is open, its
  // back-button guard cancels the hash navigation and Atlas stays on the data sources page.
  await acceptAtlasLicense(page)
  return {
    page,
    close: async () => {
      try {
        await restoreConfig()
      } finally {
        await context.close()
      }
    }
  }
}

/** Load the wizard page fresh, without waiting for the wizards (for tests that fake a failure). */
export async function loadWizardPage(page: Page) {
  await page.goto(WIZARD_URL)
  await page.reload()
}

/** The wizard list, freshly loaded. */
export async function openWizardList(page: Page) {
  await loadWizardPage(page)
  await expect(page.getByRole('button', { name: 'Select Calculate Incidence wizard' })).toBeVisible({
    timeout: MINUTE_1
  })
}

/** A wizard's form, freshly loaded. */
export async function openWizard(page: Page, wizardName = 'Calculate Incidence'): Promise<Locator> {
  await openWizardList(page)
  await page.getByRole('button', { name: `Select ${wizardName} wizard` }).click()
  const form = page.getByRole('form', { name: `${wizardName} form` })
  await expect(form).toBeVisible()
  return form
}

/**
 * The two year pickers under "Years *". #131: the design system's select, named "From year *" and
 * "To year *" (the asterisk goes once a year is chosen). React: native selects with no name.
 */
export function yearPicker(form: Locator, which: 'from' | 'to'): Locator {
  return form
    .getByRole('region', { name: '3 Conditions' })
    .getByRole('combobox', { name: which === 'from' ? /^From year/ : /^To year/ })
}

/** Choose a year, or '' for the blank first choice ("From year" / "To year"), from the picker's list. */
export async function chooseYear(form: Locator, which: 'from' | 'to', year: string) {
  const picker = yearPicker(form, which)
  await picker.focus()
  await picker.press('ArrowDown')
  const page = form.page()
  const option = page.getByRole('option', { name: year || (which === 'from' ? 'From year' : 'To year'), exact: true })
  await option.click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
}

/** Pick a typeahead option: type, then click the option whose name matches. */
export async function pickOption(page: Page, field: Locator, text: string, option: RegExp | string) {
  await field.fill(text)
  await page.getByRole('option', { name: option }).first().click()
}

export function generateButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Generate' })
}

export function dashboardDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Wizard dashboard' })
}

/** Fill the fields Calculate Incidence requires, with valid values. */
export async function fillValidIncidenceForm(page: Page, form: Locator) {
  // #131: labels without the colon; Condition 1 is a dropdown field (combobox).
  await form.getByRole('textbox', { name: 'Age Range *' }).fill('>=18')
  await chooseYear(form, 'from', '2000')
  await chooseYear(form, 'to', '2020')
  await pickOption(page, form.getByRole('combobox', { name: 'Condition 1 *' }), 'bronch', /Acute bronchitis/)
}

/**
 * Faked server answers for Generate. The wizard checks its earlier analyses, saves a bookmark, then
 * creates a cohort, then loads the dashboard. Each call can be answered, held (to see the step on
 * screen) or failed, and nothing is written to the real server. Install before the page loads: the
 * list of earlier analyses is read when the wizard starts.
 */
export const COHORT_LIST_URL = '**/d2e/d2e-webapi/cohortdefinition**'
export const BOOKMARK_URL = '**/d2e/analytics-svc/api/services/bookmark**'
export const COHORT_URL = '**/d2e/analytics-svc/api/services/cohort**'
export const DASHBOARD_URL = '**/gateway/api/dataset/shiny-live/**'

export type FakeDashboard = 'ready' | 'error' | 'silent'

/**
 * A stand-in for the Shiny dashboard page: it keeps every message it receives in window.received, and
 * says "ready" (after 1.5 s), reports an error, or stays silent.
 */
export function fakeDashboardPage(mode: FakeDashboard): string {
  const say =
    mode === 'ready'
      ? "setTimeout(() => parent.postMessage({ type: 'SHINYLIVE_READY' }, location.origin), 1500)"
      : mode === 'error'
        ? "setTimeout(() => parent.postMessage({ type: 'SHINYLIVE_ERROR' }, location.origin), 500)"
        : ''
  return `<!doctype html><html><body><p>Fake dashboard</p><script>
    window.received = []
    window.addEventListener('message', event => window.received.push(event.data))
    ${say}
  </script></body></html>`
}

type Answer = 'ok' | 'fail' | 'hold'

export type FakeGenerateServer = {
  /** Bodies of the bookmark and cohort requests, in order. */
  requests: { bookmark: string[]; cohort: string[]; dashboard: string[] }
  /** Wait until a held request has arrived, then answer it. */
  release: (call: 'bookmark' | 'cohort') => Promise<void>
  /** Change how a call is answered from now on. */
  answer: (call: 'cohortList' | 'bookmark' | 'cohort', how: Answer) => void
  /** The earlier analyses the server lists from now on (none at the start). */
  setEarlierAnalyses: (items: Record<string, unknown>[]) => void
}

export async function fakeGenerateServer(
  page: Page,
  options: { cohortList?: Answer; bookmark?: Answer; cohort?: Answer; dashboard?: FakeDashboard } = {}
): Promise<FakeGenerateServer> {
  const how = { cohortList: 'ok', bookmark: 'ok', cohort: 'ok', ...options } as Record<string, Answer>
  const requests = { bookmark: [] as string[], cohort: [] as string[], dashboard: [] as string[] }
  const waiting: Record<string, (() => void)[]> = { bookmark: [], cohort: [] }
  const reply = async (route: Route, call: 'bookmark' | 'cohort', body: unknown) => {
    if (how[call] === 'hold') await new Promise<void>(resolve => waiting[call].push(resolve))
    if (how[call] === 'fail') return route.fulfill({ status: 500, body: 'Faked failure' })
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  }

  // No earlier analyses at the start, so Generate saves a bookmark and creates a cohort.
  let earlierAnalyses: Record<string, unknown>[] = []
  await page.route(COHORT_LIST_URL, route =>
    how.cohortList === 'fail'
      ? route.fulfill({ status: 500, body: 'Faked failure' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(earlierAnalyses) })
  )
  await page.route(BOOKMARK_URL, route => {
    requests.bookmark.push(route.request().postData() ?? '')
    return reply(route, 'bookmark', { status: 'success', bmkId: 'fake-bookmark-1' })
  })
  await page.route(COHORT_URL, route => {
    requests.cohort.push(route.request().postData() ?? '')
    return reply(route, 'cohort', { cohortDefinitionId: 4242 })
  })
  await page.route(DASHBOARD_URL, route => {
    requests.dashboard.push(route.request().url())
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: fakeDashboardPage(options.dashboard ?? 'ready')
    })
  })
  return {
    requests,
    release: async call => {
      await expect.poll(() => waiting[call].length, { message: `no ${call} request is held` }).toBeGreaterThan(0)
      waiting[call].shift()?.()
    },
    answer: (call, next) => {
      how[call] = next
    },
    setEarlierAnalyses: items => {
      earlierAnalyses = items
    }
  }
}

/** What the fake dashboard page received from the wizard. */
export async function messagesSentToDashboard(page: Page): Promise<Record<string, unknown>[]> {
  const frame = page.frames().find(candidate => candidate.url().includes('/shiny-live/'))
  if (!frame) throw new Error('The dashboard frame is not on the page')
  return frame.evaluate(() => (window as unknown as { received: Record<string, unknown>[] }).received)
}

/** The element that has the keyboard focus, described for assertions. */
export async function focusedElement(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return 'page'
    return `${element.tagName.toLowerCase()} ${element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''}`.trim()
  })
}
