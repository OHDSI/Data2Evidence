import { test, expect } from '../fixtures'
import {
  DASHBOARD_CODES_URL,
  fakeDashboardCodes,
  loadWizardPage,
  ON_HANA,
  openWizardList,
  openWizardSession,
  WIZARD_NAMES,
  type WizardSession
} from './wizard-helpers'

let session: WizardSession

/**
 * #131: the data source picker is the design system's select (named "Data source"; its value is the
 * chosen source, and with no sources it is disabled and says so in its placeholder). React: an MUI
 * select named "Data source Data source" whose text is the chosen source.
 */
const dataSourcePicker = () => session.page.getByRole('combobox', { name: 'Data source', exact: true })
const expectNoSources = async () => {
  await expect(dataSourcePicker()).toHaveAttribute('placeholder', 'No data sources available')
  await expect(dataSourcePicker()).toBeDisabled()
}
const openDataSourcePicker = () => dataSourcePicker().click({ force: true })

test.beforeAll(async ({ browser }) => {
  session = await openWizardSession(browser)
})

test.afterAll(async () => {
  await session?.close()
})

test.beforeEach(async () => {
  await openWizardList(session.page)
})

test.afterEach(async () => {
  await session.page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('the Wizard tab is the first Analysis tab', async () => {
  const tabs = session.page.getByRole('tablist').getByRole('tab')
  await expect(tabs.first()).toHaveText('Wizard')
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
})

test('shows the intro text, search, view toggle and data source', async () => {
  const { page } = session
  await expect(page.getByText("We've prepared a set of pre-built scenarios to jumpstart your analysis.")).toBeVisible()
  await expect(page.getByText('Select an analysis type below to generate results, no coding needed.')).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Search wizards' })).toBeVisible()
  await expect(
    page.getByRole('group', { name: 'Wizard view' }).getByRole('button', { name: 'Grid view' })
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(dataSourcePicker()).toHaveValue('Demo dataset')
})

test('lists the wizards for this surface, and not Table 1', async () => {
  const { page } = session
  const cards = page.getByRole('button', { name: /^Select .* wizard$/ })
  await expect(cards).toHaveCount(WIZARD_NAMES.length)
  for (const name of WIZARD_NAMES) {
    await expect(page.getByRole('button', { name: `Select ${name} wizard` })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Select Table 1 wizard' })).toHaveCount(0)
})

test.describe('wizards without a dashboard in the data source', () => {
  const cards = () => session.page.getByRole('button', { name: /^Select .* wizard$/ })

  test('are hidden from the list and the search', async () => {
    const { page } = session
    await page.route(DASHBOARD_CODES_URL, fakeDashboardCodes(['calculate-incidence', 'table1', 'not-configured']))
    await openWizardList(page)
    await expect(cards()).toHaveCount(1)

    await page.getByRole('searchbox', { name: 'Search wizards' }).fill('mortality')
    await expect(page.getByText('No wizards match your search')).toBeVisible()
    await expect(cards()).toHaveCount(0)
  })

  test('leave the empty state when no wizard has one', async () => {
    const { page } = session
    await page.route(DASHBOARD_CODES_URL, fakeDashboardCodes([]))
    await loadWizardPage(page)
    await expect(page.getByText('No wizards available')).toBeVisible()
    await expect(cards()).toHaveCount(0)
  })

  test('a failed dashboard request shows the error, and Retry loads the wizards', async () => {
    const { page } = session
    let fail = true
    await page.route(DASHBOARD_CODES_URL, route =>
      fail ? route.fulfill({ status: 500, body: 'Faked failure' }) : route.fallback()
    )
    await loadWizardPage(page)
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveText(
      'Error: Request failed with status code 500'
    )
    await expect(page.getByText('No wizards available')).toHaveCount(0)
    fail = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(cards()).toHaveCount(WIZARD_NAMES.length)
  })
})

test('search matches the name', async () => {
  const { page } = session
  await page.getByRole('searchbox', { name: 'Search wizards' }).fill('mort')
  await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Select Calculate Mortality wizard' })).toBeVisible()
})

test('search matches the description', async () => {
  const { page } = session
  await page.getByRole('searchbox', { name: 'Search wizards' }).fill(ON_HANA ? 'hypotheses' : 'hypertension')
  await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Select Cross sectional Demographics wizard' })).toBeVisible()
})

test('search with no match says so', async () => {
  const { page } = session
  await page.getByRole('searchbox', { name: 'Search wizards' }).fill('zzz')
  await expect(page.getByText('No wizards match your search')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(0)
})

test('list view and grid view show the same wizards', async () => {
  const { page } = session
  const view = page.getByRole('group', { name: 'Wizard view' })
  await view.getByRole('button', { name: 'List view' }).click()
  await expect(view.getByRole('button', { name: 'List view' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(WIZARD_NAMES.length)
  await expect(page.getByRole('button', { name: 'Select Calculate Mortality wizard' })).toContainText(
    'Calculate Mortality'
  )
  await view.getByRole('button', { name: 'Grid view' }).click()
  await expect(view.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Calculate Mortality', level: 3 })).toBeVisible()
})

test('a card opens its wizard with Enter', async () => {
  const { page } = session
  await page.getByRole('button', { name: 'Select Calculate Prevalence wizard' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('form', { name: 'Calculate Prevalence form' })).toBeVisible()
})

test('a card opens its wizard with Space', async () => {
  const { page } = session
  await page.getByRole('button', { name: 'Select Calculate Prevalence wizard' }).focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('form', { name: 'Calculate Prevalence form' })).toBeVisible()
})

const WIZARDS_CONFIG_URL = '**/pa-config-svc/wizards/config**'
const SOURCES_URL = '**/WebAPI/source/sources**'
const ROLES_URL = '**/usermgmt/api/me/roles**'

test.describe('loading and failures (faked server answers)', () => {
  test('says it is loading while the wizards load', async () => {
    const { page } = session
    let release = () => {}
    const held = new Promise<void>(resolve => (release = resolve))
    await page.route(WIZARDS_CONFIG_URL, async route => {
      await held
      await route.continue()
    })
    await loadWizardPage(page)
    await expect(page.getByRole('status')).toHaveText('Loading wizards...')
    release()
    await expect(page.getByRole('button', { name: 'Select Calculate Incidence wizard' })).toBeVisible()
  })

  test('shows the error when the wizards cannot be loaded, and Retry loads them', async () => {
    const { page } = session
    let fail = true
    await page.route(WIZARDS_CONFIG_URL, route =>
      fail ? route.fulfill({ status: 500, body: 'Faked failure' }) : route.continue()
    )
    await loadWizardPage(page)
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveText(
      'Error: Request failed with status code 500'
    )
    fail = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(WIZARD_NAMES.length)
  })

  test('says when the data sources cannot be loaded, and still lists the wizards', async () => {
    const { page } = session
    await page.route(SOURCES_URL, route => route.fulfill({ status: 500, body: 'Faked failure' }))
    await loadWizardPage(page)
    await expect(page.getByText('Unable to load data sources')).toBeVisible()
    await expectNoSources()
    await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(WIZARD_NAMES.length)
  })

  test('says when there are no data sources', async () => {
    const { page } = session
    await page.route(SOURCES_URL, route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
    await loadWizardPage(page)
    await expectNoSources()
    await expect(page.getByText('Unable to load data sources')).toHaveCount(0)
  })

  test('offers only the data sources the user is a researcher on', async () => {
    const { page } = session
    await page.route(ROLES_URL, route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ datasetRoles: [] }) })
    )
    await loadWizardPage(page)
    await expectNoSources()
  })
})

test.describe('choosing a data source (a second source is faked)', () => {
  const FAKE_SOURCE = {
    sourceId: 9999,
    sourceKey: 'fake-source-key',
    sourceName: 'Fake source',
    sourceDialect: 'postgresql'
  }

  test('lists the sources in name order, remembers the choice for Atlas and reloads the wizards', async () => {
    const { page } = session
    await page.route(SOURCES_URL, async route => {
      const response = await route.fetch()
      const sources = await response.json()
      await route.fulfill({ response, json: [...sources, FAKE_SOURCE] })
    })
    await page.route(ROLES_URL, async route => {
      const response = await route.fetch()
      const roles = await response.json()
      const datasetRoles = [...roles.datasetRoles, { role: 'STUDY_RESEARCHER', datasetId: FAKE_SOURCE.sourceKey }]
      await route.fulfill({ response, json: { ...roles, datasetRoles } })
    })
    const demoKey = await page.evaluate(() => localStorage.getItem('selectedVocabulary'))
    try {
      await openWizardList(page)
      await expect(dataSourcePicker()).toHaveValue('Demo dataset')

      await openDataSourcePicker()
      await expect(page.getByRole('option')).toHaveText(['Demo dataset', 'Fake source'])
      const configRequest = page.waitForRequest(
        request => request.url().includes('/wizards/config') && request.url().includes(FAKE_SOURCE.sourceKey)
      )
      await page.getByRole('option', { name: 'Fake source' }).click()
      await configRequest
      await expect(dataSourcePicker()).toHaveValue('Fake source')
      expect(await page.evaluate(() => localStorage.getItem('selectedVocabulary'))).toBe(FAKE_SOURCE.sourceKey)

      await openDataSourcePicker()
      await page.getByRole('option', { name: 'Demo dataset' }).click()
      await expect(dataSourcePicker()).toHaveValue('Demo dataset')
      expect(await page.evaluate(() => localStorage.getItem('selectedVocabulary'))).toBe(demoKey)
      await expect(page.getByRole('button', { name: /^Select .* wizard$/ })).toHaveCount(WIZARD_NAMES.length)
    } finally {
      await page.evaluate(key => key && localStorage.setItem('selectedVocabulary', key), demoKey)
    }
  })
})

test.describe('the bundle Atlas loads', () => {
  const BUNDLE_URL = '/atlas/plugins/wizards/index.system.js'
  type Lifecycles = Record<string, (props?: unknown) => Promise<unknown>>
  type CheckWindow = Window & {
    System: { import(url: string): Promise<Lifecycles> }
    wizardsBundle?: Lifecycles
    wizardsCheckProps?: Record<string, unknown>
  }

  test('exports the single-spa lifecycles, and mounts, updates, unmounts and mounts again', async () => {
    const { page } = session
    const names = await page.evaluate(async url => {
      const win = window as unknown as CheckWindow
      const bundle = await win.System.import(url)
      win.wizardsBundle = bundle
      return Object.keys(bundle)
        .filter(name => typeof bundle[name] === 'function')
        .sort()
    }, BUNDLE_URL)
    expect(names).toEqual(['bootstrap', 'mount', 'unmount', 'update'])

    const lifecycle = (step: string, hostContextOnly = false) =>
      page.evaluate(
        async ({ step, hostContextOnly }) => {
          const win = window as unknown as CheckWindow
          if (!win.wizardsCheckProps) {
            const domElement = document.createElement('div')
            domElement.id = 'wizards-bundle-check'
            document.body.appendChild(domElement)
            win.wizardsCheckProps = {
              name: 'wizards-bundle-check',
              appId: 'wizards-bundle-check',
              domElement,
              isAtlas: true,
              getToken: async () => '',
              username: 'admin',
              locale: 'en',
              hostContext: { check: 1 },
              authContext: {}
            }
          }
          const props = hostContextOnly
            ? { name: 'wizards-bundle-check', hostContext: { check: 2 } }
            : win.wizardsCheckProps
          await win.wizardsBundle![step](props)
        },
        { step, hostContextOnly }
      )
    const check = page.locator('#wizards-bundle-check')
    const checkWizard = check.getByRole('searchbox', { name: 'Search wizards' })

    try {
      await lifecycle('bootstrap')
      await lifecycle('mount')
      await expect(checkWizard).toBeVisible()
      await lifecycle('update', true)
      await expect(checkWizard).toBeVisible()
      await lifecycle('unmount')
      await expect(check.locator('*')).toHaveCount(0)
      await lifecycle('mount')
      await expect(checkWizard).toBeVisible()
      await lifecycle('unmount')
      await expect(check.locator('*')).toHaveCount(0)
    } finally {
      await page.evaluate(() => document.getElementById('wizards-bundle-check')?.remove())
    }
  })
})
