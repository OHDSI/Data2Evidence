import type { Browser, Page } from '@playwright/test'
import { test, expect, openAdminPortalFromAtlas, openAtlasDataExploration } from '../fixtures'
import { deleteExploration, explorationBookmarkCard } from '../explorations'
import {
  ALL_OFF,
  ALL_ON,
  type ChartType,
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
  setupMonthOfBirthByGender,
  signInAsAdmin,
  waitForChart,
  warningDialog,
  xTicks
} from '../pa-chart-types'

const TEST_NAME = 'patient-analytics-chart-types'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

const WARNING_TEXT = "will be cleared as they're only supported on the stacked bar chart"
const colourBy = (page: Page) => page.locator('.x-axis-color-button button.axisMenuButton')

async function setChartTypesAsAdmin(browser: Browser, baseURL: string | undefined, flags: ChartTypeFlags) {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, baseURL })
  try {
    await signInAsAdmin(page)
    await openAdminPortalFromAtlas(page)
    await setChartTypes(page, flags)
  } finally {
    await page.close()
  }
}

test.beforeAll(async ({ browser }, testInfo) => setChartTypesAsAdmin(browser, testInfo.project.use.baseURL, ALL_ON))
test.afterAll(async ({ browser }, testInfo) => setChartTypesAsAdmin(browser, testInfo.project.use.baseURL, ALL_OFF))

async function openNewExploration(page: Page) {
  await page.getByTestId('explorations-new-btn').click()
  await expect(page.getByText('2,694 / 2,694')).toBeVisible()
  await waitForChart(page)
}

async function startMonthOfBirthByGender(page: Page) {
  await signInAsAdmin(page)
  await openAtlasDataExploration(page)
  await openNewExploration(page)
  await setupMonthOfBirthByGender(page)
  await expect.poll(() => xTicks(page)).toContain('6 - 9')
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

async function switchWithWarning(page: Page, label: ChartType) {
  await pickChartType(page, label)
  await page.getByTestId('pa-chart-type-warning-confirm-btn').click()
  await closeChartTypeMenu(page)
  await waitForChart(page)
}

async function switchQuietly(page: Page, label: ChartType) {
  await pickChartType(page, label)
  await expect(warningDialog(page)).toBeHidden()
  await closeChartTypeMenu(page)
  await waitForChart(page)
}

async function addDistributionCurve(page: Page) {
  await openChartTypeMenu(page)
  await distributionCurve(page).check()
  await closeChartTypeMenu(page)
  await waitForChart(page)
}

async function expectOffsetBars(page: Page) {
  await expect
    .poll(async () => {
      const bars = (await figure(page)).traces.filter(t => t.type === 'bar')
      return bars.length > 0 && bars.every(t => typeof t.offset === 'number')
    })
    .toBe(true)
}

async function expectChartScreenshot(page: Page, name: string) {
  await page.mouse.move(0, 0)
  await expect.soft(page.locator('#pane-right .js-plotly-plot')).toHaveScreenshot(`chart-types-${name}.png`)
}

async function expectWarning(page: Page) {
  await expect(warningDialog(page)).toBeVisible()
  await expect(warningDialog(page)).toContainText('Change chart type?')
  await expect(warningDialog(page)).toContainText(WARNING_TEXT)
}

test('menu, warning and overlapping types', async ({ page }) => {
  test.slow()
  await startMonthOfBirthByGender(page)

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
  await expectChartScreenshot(page, 'overlapping-histogram')

  await switchQuietly(page, 'Overlapping Bar Chart')
  await expectOffsetBars(page)
  await expectChartScreenshot(page, 'overlapping-bar-chart')

  await switchQuietly(page, 'Stacked Bar Chart')
  await expect.poll(() => barmode(page)).toBe('stack')
  await expect(colourBy(page)).toBeEnabled()
  await expect(page.getByTestId('pa-axis-menu-btn-x2')).toBeEnabled()
})

test('distribution curve', async ({ page }) => {
  test.slow()
  await startMonthOfBirthByGender(page)

  await switchWithWarning(page, 'Overlapping Histogram')
  await addDistributionCurve(page)
  await expect.poll(() => curveCount(page)).toBeGreaterThan(0)
  await expectChartScreenshot(page, 'histogram-distribution-curve')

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
  await startMonthOfBirthByGender(page)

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
  expect(kdpTicks).toContain('6')
  expect(kdpTicks).not.toContain('6 - 9')
  await expectChartScreenshot(page, 'kernel-density-plot')
  await openChartTypeMenu(page)
  await expect(distributionCurve(page)).toBeDisabled()

  await switchQuietly(page, 'Stacked Bar Chart')
  await expect.poll(() => xTicks(page)).toContain('6 - 9')

  await pickAxis(page, 'stack', ['Reset Selection'])
  await page.getByTitle('Basic Data - Gender').getByText('All').click()
  await page.getByText('FEMALE - FEMALE').click()
  await page.keyboard.press('Escape')
  await waitForChart(page)
  await pickAxis(page, 'x1', ['Basic Data', 'Gender'])
  await switchWithWarning(page, 'Kernel Density Plot')
  await expect(chartTypeButton(page)).toContainText('Kernel Density Plot')
  await expect.poll(() => traceTypes(page)).toEqual(['bar'])
  expect(await yTitle(page)).toBe('Basic Data - Patient Count')
  await expect.poll(() => xTicks(page)).toEqual(['FEMALE'])
  await expectChartScreenshot(page, 'kernel-density-one-value')
})

async function backToList(page: Page) {
  await page.locator('#pane-left').getByRole('link', { name: 'Data exploration' }).click()
}

async function reopen(page: Page, name: string) {
  await page.reload()
  await openAtlasDataExploration(page)
  await explorationBookmarkCard(page, name).click()
  await waitForChart(page)
}

async function reloadNewExploration(page: Page) {
  await page.reload()
  await openAtlasDataExploration(page)
  await openNewExploration(page)
}

async function saveOverlappingBarWithCurve(page: Page, name: string) {
  await startMonthOfBirthByGender(page)
  await switchWithWarning(page, 'Overlapping Bar Chart')
  await addDistributionCurve(page)
  await page.getByTestId('pa-save-cohort-btn').click()
  await page.getByRole('textbox', { name: 'Enter name' }).fill(name)
  await page.getByTestId('pa-save-dialog-save-btn').click()
  await expect(page.getByText('Filters saved.')).toBeVisible()
  await expect(page.getByText('Filters saved.')).toBeHidden()
}

async function expectSavedOverlappingBar(page: Page) {
  await expect(chartTypeButton(page)).toContainText('Overlapping Bar Chart')
  await expect.poll(() => barmode(page)).toBe('overlay')
  await expectOffsetBars(page)
  await expect.poll(() => curveCount(page)).toBeGreaterThan(0)
}

async function changeTypeAndLeave(page: Page) {
  await pickChartType(page, 'Stacked Bar Chart')
  await closeChartTypeMenu(page)
  await backToList(page)
  await expect(page.getByText('You have unsaved changes')).toBeVisible()
  await page.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page.getByTestId('explorations-page')).toBeVisible()
}

async function expectStackedFallback(page: Page) {
  await expect(chartTypeButton(page)).toContainText('Stacked Bar Chart')
  await expect.poll(() => barmode(page)).toBe('stack')
  expect(await traceTypes(page)).not.toContain('scatter')
  await openChartTypeMenu(page)
  expect(await chartTypeMenuItems(page)).toEqual([
    'Chart Types',
    'Stacked Bar Chart [selected]',
    'Overlapping Histogram',
    'Kernel Density Plot',
    'Overlay',
    'Distribution Curve'
  ])
  await expect(distributionCurve(page)).not.toBeChecked()
  await closeChartTypeMenu(page)
}

async function expectHistogramOnlyMenu(page: Page) {
  await reloadNewExploration(page)
  await openChartTypeMenu(page)
  expect(await chartTypeMenuItems(page)).toEqual([
    'Chart Types',
    'Stacked Bar Chart [selected]',
    'Overlapping Histogram',
    'Overlay',
    'Distribution Curve'
  ])
  await closeChartTypeMenu(page)
}

test('saved exploration keeps its chart type', async ({ page, browser }, testInfo) => {
  test.slow()
  const baseURL = testInfo.project.use.baseURL
  const NAME = `Chart type e2e ${Date.now().toString(36)}`
  let saved = false
  try {
    await saveOverlappingBarWithCurve(page, NAME)
    saved = true

    await backToList(page)
    await explorationBookmarkCard(page, NAME).click()
    await waitForChart(page)
    await expectSavedOverlappingBar(page)
    await expectChartScreenshot(page, 'saved-overlapping-bar-chart')
    await changeTypeAndLeave(page)

    await setChartTypesAsAdmin(browser, baseURL, { histogram: true, barChart: false, kdp: true })
    await reopen(page, NAME)
    await expectStackedFallback(page)
    await expectChartScreenshot(page, 'saved-stacked-fallback')

    await setChartTypesAsAdmin(browser, baseURL, ALL_ON)
    await reopen(page, NAME)
    await expect(chartTypeButton(page)).toContainText('Overlapping Bar Chart')
    await expect.poll(() => curveCount(page)).toBeGreaterThan(0)

    await setChartTypesAsAdmin(browser, baseURL, { histogram: true, barChart: false, kdp: false })
    await expectHistogramOnlyMenu(page)

    await setChartTypesAsAdmin(browser, baseURL, ALL_OFF)
    await reloadNewExploration(page)
    await expect(chartTypeButton(page)).toHaveCount(0)
  } finally {
    if (saved) {
      await page.reload()
      await openAtlasDataExploration(page)
      await deleteExploration(page, NAME)
      await expect(page.getByText('Saved filter deleted.')).toBeVisible()
    }
  }
})
