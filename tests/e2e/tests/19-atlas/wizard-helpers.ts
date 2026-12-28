import { expect, acceptAtlasLicense, getBearerToken } from '../fixtures'
import type { Browser, Locator, Page, Route } from '@playwright/test'
import { MINUTE_1 } from '../const'
import { target } from '../target'

/**
 * Shared setup for the Atlas wizard tests (plugins/atlas/subplugins/wizards, Analysis -> Wizard).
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

export const ON_HANA = target.name === 'hana'

export const COMMON_WIZARD_IDS = [
  'calculate-incidence',
  'calculate-prevalence',
  'calculate-mortality',
  'cross-sectional-demographics'
]
const WIZARD_IDS = [
  ...COMMON_WIZARD_IDS,
  'table1',
  ...(ON_HANA ? ['loss-to-follow-up', '30-day-readmission', 'length-of-stay'] : [])
]
export const WIZARD_NAMES = [
  'Calculate Incidence',
  'Calculate Prevalence',
  'Calculate Mortality',
  'Cross sectional Demographics',
  ...(ON_HANA ? ['Loss to Follow-up (LTFU)', '30-day readmission rate', 'Length of stay (LOS)'] : [])
]

export const REQUIRED_ONLY_ON_HANA = [
  'Gender',
  'Ethnicity',
  'Race',
  'Systolic Blood Pressure',
  'Diastolic Blood Pressure',
  'Pulse Rate',
  'Respiratory Rate'
]
export const fieldLabel = (name: string) => (ON_HANA && REQUIRED_ONLY_ON_HANA.includes(name) ? `${name} *` : name)

const PA_CONFIG_SERVICE = '/d2e/pa-config-svc/services/config.xsjs'

export async function keepDemoDatasetConfig(page: Page): Promise<() => Promise<void>> {
  const authorization = async () => {
    const token = await getBearerToken(page)
    if (!token) throw new Error('Cannot keep the Demo dataset configuration: bearer token is missing')
    return { authorization: `Bearer ${token}` }
  }

  const headers = await authorization()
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

  return async () => {
    const response = await page.request.post(PA_CONFIG_SERVICE, {
      headers: await authorization(),
      data: {
        action: 'activate',
        configId: meta.configId,
        configName: meta.configName,
        dependentConfig: meta.dependentConfig,
        config
      }
    })
    const body = await response.json().catch(() => null)
    expect(
      response.ok() && body?.activated,
      `activate returned ${response.status()} ${JSON.stringify(body)}`
    ).toBeTruthy()
  }
}

export const DASHBOARD_CODES_URL = '**/system-portal/dataset/dashboard-codes**'

export const fakeDashboardCodes = (names: string[]) => (route: Route) =>
  route.fulfill({ json: names.map(name => ({ name, type: 'cohort', language: 'python', queries: [] })) })

export type WizardSession = { page: Page; close: () => Promise<void> }

export async function openWizardSession(browser: Browser, wizardIds = WIZARD_IDS): Promise<WizardSession> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  await context.route(DASHBOARD_CODES_URL, fakeDashboardCodes(wizardIds))
  const page = await context.newPage()
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Demo dataset').first()).toBeVisible({ timeout: MINUTE_1 })
  await acceptAtlasLicense(page)
  return { page, close: () => context.close() }
}

export async function loadWizardPage(page: Page) {
  await page.goto(WIZARD_URL)
  await page.reload()
}

export async function openWizardList(page: Page) {
  await loadWizardPage(page)
  await expect(page.getByRole('button', { name: 'Select Calculate Incidence wizard' })).toBeVisible({
    timeout: MINUTE_1
  })
}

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

export async function chooseYear(form: Locator, which: 'from' | 'to', year: string) {
  const picker = yearPicker(form, which)
  await picker.focus()
  await picker.press('ArrowDown')
  const page = form.page()
  const option = page.getByRole('option', { name: year || (which === 'from' ? 'From year' : 'To year'), exact: true })
  await option.click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
}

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

export async function fillValidIncidenceForm(page: Page, form: Locator) {
  // #131: labels without the colon; Condition 1 is a dropdown field (combobox).
  await form.getByRole('textbox', { name: 'Age Range *' }).fill('>=18')
  await chooseYear(form, 'from', '2000')
  await chooseYear(form, 'to', '2020')
  await pickOption(page, form.getByRole('combobox', { name: 'Condition 1 *' }), 'bronch', /Acute bronchitis/)
}

export const COHORT_LIST_URL = '**/d2e/d2e-webapi/cohortdefinition**'
export const BOOKMARK_URL = '**/d2e/analytics-svc/api/services/bookmark**'
export const COHORT_URL = '**/d2e/analytics-svc/api/services/cohort**'
export const DASHBOARD_URL = '**/gateway/api/dataset/shiny-live/**'

export type FakeDashboard = 'ready' | 'error' | 'silent'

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
  requests: { bookmark: string[]; cohort: string[]; dashboard: string[] }
  release: (call: 'bookmark' | 'cohort') => Promise<void>
  answer: (call: 'cohortList' | 'bookmark' | 'cohort', how: Answer) => void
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

export async function messagesSentToDashboard(page: Page): Promise<Record<string, unknown>[]> {
  const frame = page.frames().find(candidate => candidate.url().includes('/shiny-live/'))
  if (!frame) throw new Error('The dashboard frame is not on the page')
  return frame.evaluate(() => (window as unknown as { received: Record<string, unknown>[] }).received)
}

export async function focusedElement(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return 'page'
    return `${element.tagName.toLowerCase()} ${element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''}`.trim()
  })
}
