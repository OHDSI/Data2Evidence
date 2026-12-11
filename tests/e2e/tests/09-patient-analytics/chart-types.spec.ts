import type { Browser, Page } from '@playwright/test'
import { test, expect, openAdminPortalFromAtlas, openAtlasDataExploration } from '../fixtures'
import {
  ALL_OFF,
  ALL_ON,
  type ChartTypeFlags,
  chartTypeButton,
  chartTypeMenuItems,
  closeChartTypeMenu,
  distributionCurve,
  figure,
  openChartTypeMenu,
  pickAxis,
  pickChartType,
  setChartTypes,
  setupAgeByGender,
  signInAsAdmin,
  waitForChart,
  warningDialog,
  xTicks
} from '../pa-chart-types'

const TEST_NAME = 'patient-analytics-chart-types'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)
test.describe.configure({ mode: 'serial', retries: 2 })

const WARNING_TEXT = "will be cleared as they're only supported on the stacked bar chart"
const colourBy = (page: Page) => page.locator('.x-axis-color-button button.axisMenuButton')

async function withAdmin(browser: Browser, baseURL: string | undefined, flags: ChartTypeFlags) {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL })
  try {
    await signInAsAdmin(page)
    await openAdminPortalFromAtlas(page)
    await setChartTypes(page, flags)
  } finally {
    await page.close()
  }
}

test.beforeAll(async ({ browser }, testInfo) => withAdmin(browser, testInfo.project.use.baseURL, ALL_ON))
test.afterAll(async ({ browser }, testInfo) => withAdmin(browser, testInfo.project.use.baseURL, ALL_OFF))

async function openNewExploration(page: Page) {
  await page.getByTestId('explorations-new-btn').click()
  await expect(page.getByText('2,694 / 2,694')).toBeVisible()
  await waitForChart(page)
}

async function startAgeByGender(page: Page) {
  await signInAsAdmin(page)
  await openAtlasDataExploration(page)
  await openNewExploration(page)
  await setupAgeByGender(page)
  await expect.poll(() => xTicks(page)).toContain('40 - 50')
}

async function barmode(page: Page) {
  return (await figure(page)).barmode
}

async function yTitle(page: Page) {
  return (await figure(page)).yTitle
}

async function traceTypes(page: Page) {
  return (await figure(page)).traces.map(t => t.type)
}

async function curveCount(page: Page) {
  return (await figure(page)).traces.filter(t => t.type === 'scatter' && t.mode === 'lines').length
}

async function switchWithWarning(page: Page, label: string) {
  await pickChartType(page, label)
  await page.getByTestId('pa-chart-type-warning-confirm-btn').click()
  await closeChartTypeMenu(page)
  await waitForChart(page)
}

async function switchQuietly(page: Page, label: string) {
  await pickChartType(page, label)
  await expect(warningDialog(page)).toBeHidden()
  await closeChartTypeMenu(page)
  await waitForChart(page)
}

async function expectWarning(page: Page) {
  await expect(warningDialog(page)).toBeVisible()
  await expect(warningDialog(page)).toContainText('Change chart type?')
  await expect(warningDialog(page)).toContainText(WARNING_TEXT)
}

test('menu, warning and overlapping types', async ({ page }) => {
  test.slow()
  await startAgeByGender(page)

  await expect(chartTypeButton(page)).toContainText('Stacked Bar Chart')
  await openChartTypeMenu(page)
  expect(await chartTypeMenuItems(page)).toEqual([
    'Chart Types',
    'Stacked Bar Chart [selected]',
    'Overlapping Histogram',
    'Overlapping Bar Chart',
    'Kernel Density Plot',
    'Overlay',
    'Distribution Curve'
  ])
  await expect(distributionCurve(page)).toBeDisabled()

  await pickChartType(page, 'Overlapping Histogram')
  await expectWarning(page)
  await page.getByTestId('pa-chart-type-warning-cancel-btn').click()
  await expect(warningDialog(page)).toBeHidden()
  await expect.poll(() => barmode(page)).toBe('stack')

  await pickChartType(page, 'Overlapping Histogram')
  await expectWarning(page)
  await page.keyboard.press('Escape')
  await expect(warningDialog(page)).toBeHidden()
  await expect.poll(() => barmode(page)).toBe('stack')

  await switchWithWarning(page, 'Overlapping Histogram')
  await expect.poll(() => barmode(page)).toBe('overlay')
  const histogram = (await figure(page)).traces.filter(t => t.type === 'bar')
  expect(histogram.length).toBeGreaterThan(0)
  for (const trace of histogram) expect(trace.opacity).toBe(0.3)
  await expect(page.getByTestId('pa-axis-menu-btn-x2')).toBeDisabled()
  await expect(colourBy(page)).toBeDisabled()
  await expect(page.getByText('2,694 / 2,694')).toBeVisible()

  await switchQuietly(page, 'Overlapping Bar Chart')
  await expect
    .poll(async () =>
      (await figure(page)).traces.filter(t => t.type === 'bar').every(t => typeof t.offset === 'number')
    )
    .toBe(true)

  await switchQuietly(page, 'Stacked Bar Chart')
  await expect.poll(() => barmode(page)).toBe('stack')
  await expect(colourBy(page)).toBeEnabled()
  await expect(page.getByTestId('pa-axis-menu-btn-x2')).toBeEnabled()
})

test('distribution curve', async ({ page }) => {
  test.slow()
  await startAgeByGender(page)

  await switchWithWarning(page, 'Overlapping Histogram')
  await openChartTypeMenu(page)
  await distributionCurve(page).check()
  await closeChartTypeMenu(page)
  await waitForChart(page)
  await expect.poll(() => curveCount(page)).toBeGreaterThan(0)

  await switchQuietly(page, 'Overlapping Bar Chart')
  await expect.poll(() => curveCount(page)).toBeGreaterThan(0)
  await openChartTypeMenu(page)
  await expect(distributionCurve(page)).toBeChecked()

  await switchQuietly(page, 'Stacked Bar Chart')
  await expect.poll(() => traceTypes(page)).not.toContain('scatter')
  await openChartTypeMenu(page)
  await expect(distributionCurve(page)).toBeDisabled()
  await expect(distributionCurve(page)).not.toBeChecked()

  await switchWithWarning(page, 'Overlapping Histogram')
  await openChartTypeMenu(page)
  await expect(distributionCurve(page)).not.toBeChecked()
  await closeChartTypeMenu(page)
  await expect.poll(() => traceTypes(page)).not.toContain('scatter')
})

test('kernel density plot', async ({ page }) => {
  test.slow()
  await startAgeByGender(page)

  await switchWithWarning(page, 'Kernel Density Plot')
  await expect.poll(() => yTitle(page)).toBe('Density')
  const kdp = (await figure(page)).traces
  expect(kdp.length).toBeGreaterThan(0)
  for (const trace of kdp) {
    expect(trace.type).toBe('scatter')
    expect(trace.fill).toBe('tozeroy')
    expect(trace.hovertemplate).toContain('Density:')
  }
  const kdpTicks = await xTicks(page)
  expect(kdpTicks).toContain('40')
  expect(kdpTicks).not.toContain('40 - 50')
  await openChartTypeMenu(page)
  await expect(distributionCurve(page)).toBeDisabled()

  await switchQuietly(page, 'Stacked Bar Chart')
  await expect.poll(() => xTicks(page)).toContain('40 - 50')

  await pickAxis(page, 'stack', ['Reset Selection'])
  await page.getByTitle('Basic Data - Gender').getByText('All').click()
  await page.getByText('FEMALE - FEMALE').click()
  await page.keyboard.press('Escape')
  await waitForChart(page)
  await pickAxis(page, 'x1', ['Basic Data', 'Gender'])
  await pickChartType(page, 'Kernel Density Plot')
  const warned = await warningDialog(page)
    .waitFor({ state: 'visible', timeout: 2000 })
    .then(
      () => true,
      () => false
    )
  if (warned) await page.getByTestId('pa-chart-type-warning-confirm-btn').click()
  await closeChartTypeMenu(page)
  await waitForChart(page)
  await expect.poll(() => traceTypes(page)).toEqual(['bar'])
  expect(await yTitle(page)).toBe('Basic Data - Patient Count')
  await expect.poll(() => xTicks(page)).toEqual(['FEMALE'])
})
