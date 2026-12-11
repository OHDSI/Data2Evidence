import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'

export type ChartTypeFlags = { histogram: boolean; barChart: boolean; kdp: boolean }
export const ALL_ON: ChartTypeFlags = { histogram: true, barChart: true, kdp: true }
export const ALL_OFF: ChartTypeFlags = { histogram: false, barChart: false, kdp: false }
const FLAG_LABELS: Record<keyof ChartTypeFlags, string> = {
  histogram: 'Enable Overlapping Histogram',
  barChart: 'Enable Overlapping Bar Chart',
  kdp: 'Enable Kernel Density Plot'
}

export async function signInAsAdmin(page: Page) {
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

export async function setChartTypes(page: Page, flags: ChartTypeFlags) {
  await page.getByRole('link', { name: 'Setup' }).click()
  await page
    .locator('div')
    .filter({ hasText: /^Data exploration configurationConfigure data explorationConfigure$/ })
    .getByTestId('button')
    .click()
  await page.locator('[id="__xmlview0--dataModelConfigurationsCombo-arrow"]').click()
  await page.getByRole('option', { name: 'OMOP_DM' }).click()
  await page.locator('[role="tab"][title="Charts"]').click()
  const histogramBox = page.getByRole('checkbox', { name: FLAG_LABELS.histogram, exact: true })
  const panel = page.locator('.sapMPanel').filter({
    has: page.getByRole('checkbox', { name: FLAG_LABELS.histogram, exact: true, includeHidden: true })
  })
  const expander = panel.locator('[id$="-CollapsedImg"]')
  await expect(async () => {
    if ((await expander.getAttribute('aria-expanded')) === 'false') await expander.click()
    await expect(histogramBox).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30000 })
  for (const key of Object.keys(FLAG_LABELS) as (keyof ChartTypeFlags)[]) {
    const box = page.getByRole('checkbox', { name: FLAG_LABELS[key], exact: true })
    await expect(async () => {
      if ((await box.isChecked()) !== flags[key]) {
        await box.click()
        await page.waitForTimeout(500)
      }
      await expect(box).toBeChecked({ checked: flags[key], timeout: 2000 })
    }).toPass({ timeout: 30000 })
  }
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Configuration saved.')).toBeVisible()
}

export type ChartType = 'Stacked Bar Chart' | 'Overlapping Histogram' | 'Overlapping Bar Chart' | 'Kernel Density Plot'

export const chartTypeButton = (page: Page): Locator => page.getByTitle('Chart type', { exact: true })
const chartTypeMenu = (page: Page) =>
  page.locator('.bar-display-mode-axis-button .dropdownmenu-container').filter({ visible: true })
export const distributionCurve = (page: Page): Locator => page.getByRole('checkbox', { name: 'Distribution Curve' })

export async function openChartTypeMenu(page: Page) {
  if (!(await chartTypeMenu(page).count())) await chartTypeButton(page).click()
  await expect(chartTypeMenu(page)).toBeVisible()
}

export async function closeChartTypeMenu(page: Page) {
  if (await chartTypeMenu(page).count()) await chartTypeButton(page).click()
  await expect(chartTypeMenu(page)).toHaveCount(0)
}

export async function chartTypeMenuItems(page: Page): Promise<string[]> {
  return chartTypeMenu(page)
    .locator('.dropdownmenuitem-container')
    .evaluateAll(els =>
      els.map(e => (e.textContent ?? '').trim() + (e.classList.contains('selected') ? ' [selected]' : ''))
    )
}

export async function pickChartType(page: Page, label: ChartType) {
  await openChartTypeMenu(page)
  await chartTypeMenu(page)
    .locator('.dropdownmenuitem-container')
    .filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) })
    .click()
}

export const warningDialog = (page: Page): Locator => page.getByTestId('pa-chart-type-warning-dialog')

export async function waitForChart(page: Page) {
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
}

export async function pickAxis(page: Page, axis: 'x1' | 'x2' | 'stack', path: string[]) {
  await page.getByTestId(`pa-axis-menu-btn-${axis}`).click()
  const menu = page.getByTestId(`pa-dropdown-menu-${axis}`)
  for (const item of path) await menu.getByText(item, { exact: true }).click()
  await waitForChart(page)
}

export async function setupAgeByGender(page: Page) {
  await pickAxis(page, 'x2', ['Reset Selection'])
  await pickAxis(page, 'x1', ['Basic Data', 'Age'])
  await pickAxis(page, 'stack', ['Basic Data', 'Gender'])
}

type Trace = {
  type: string
  mode?: string
  fill?: string
  opacity?: number
  offset?: number
  hovertemplate?: string
}
export type Figure = { barmode: string; yTitle: string; traces: Trace[] }

export async function figure(page: Page): Promise<Figure> {
  return page.locator('#pane-right .js-plotly-plot').evaluate((gd: any) => ({
    barmode: gd.layout.barmode,
    yTitle: gd.layout.yaxis?.title?.text ?? '',
    traces: gd.data.map((t: any) => ({
      type: t.type,
      mode: t.mode,
      fill: t.fill,
      opacity: t.marker?.opacity,
      offset: t.offset,
      hovertemplate: t.hovertemplate
    }))
  }))
}

export const xTicks = (page: Page): Promise<string[]> =>
  page.locator('#pane-right g.xaxislayer-above text').allTextContents()
