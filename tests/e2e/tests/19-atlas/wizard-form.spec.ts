import { test, expect } from '../fixtures'
import type { Locator } from '@playwright/test'
import {
  chooseYear,
  dashboardDialog,
  fieldLabel,
  loadWizardPage,
  generateButton,
  openWizard,
  openWizardSession,
  pickOption,
  yearPicker,
  ON_HANA,
  REQUIRED_ONLY_ON_HANA,
  type WizardSession
} from './wizard-helpers'

let session: WizardSession
let form: Locator

test.beforeAll(async ({ browser }) => {
  session = await openWizardSession(browser)
})

test.afterAll(async () => {
  await session?.close()
})

test.beforeEach(async () => {
  form = await openWizard(session.page)
})

// #131: labels inside the outlined field, without React's trailing colon ("Age Range *", not
const field = (name: string) => form.getByRole('textbox', { name: fieldLabel(name), exact: true })
const typeahead = (name: string) => form.getByRole('combobox', { name: fieldLabel(name), exact: true })
const pickedCondition = ON_HANA ? /^Acute bronchitis$/ : /^Acute bronchitis \(\d+\)$/
const bodyMeasurementHeading = ON_HANA ? 'Body measurement, required group' : 'Body measurement'

test.afterEach(async () => {
  await session.page.unrouteAll({ behavior: 'ignoreErrors' })
})
const alerts = () => session.page.getByRole('alert')

test.describe('layout', () => {
  test('shows the name, data source, description and note', async () => {
    const { page } = session
    await expect(page.getByRole('heading', { name: 'Calculate Incidence', level: 2 })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Data source' })).toHaveValue('Demo dataset')
    await expect(
      page.getByText('This wizard will calculate the incidence for a particular clinical condition.')
    ).toBeVisible()
    await expect(
      page.getByText(
        'Note: this is a very rough approximation that is just a starting point for a more comprehensive analysis.'
      )
    ).toBeVisible()
  })

  test('has the form structure of the original', async () => {
    // #131: each label sits inside its field (after it in this tree) without the colon, the
    await expect(form).toMatchAriaSnapshot(`
      - form "Calculate Incidence form":
        - region "1 Person":
          - heading "1 Person" [level=2]
          - textbox "Age Range *"
          - text: Age Range *
          - button "Age Range valid formats"
          - combobox "${fieldLabel('Gender')}"
          - text: ${fieldLabel('Gender')}
          - combobox "${fieldLabel('Ethnicity')}"
          - text: ${fieldLabel('Ethnicity')}
          - combobox "${fieldLabel('Race')}"
          - text: ${fieldLabel('Race')}
        - region "2 Measurement":
          - heading "2 Measurement" [level=2]
          - heading "${bodyMeasurementHeading}" [level=3]
          - button "Body measurement requirements"
          - textbox "Height"
          - text: Height
          - button "Height valid formats"
          - textbox "Weight"
          - text: Weight
          - button "Weight valid formats"
          - textbox "BMI"
          - text: BMI
          - button "BMI valid formats"
          - heading "Vitals" [level=3]
          - textbox "${fieldLabel('Systolic Blood Pressure')}"
          - text: ${fieldLabel('Systolic Blood Pressure')}
          - textbox "${fieldLabel('Diastolic Blood Pressure')}"
          - text: ${fieldLabel('Diastolic Blood Pressure')}
          - textbox "${fieldLabel('Pulse Rate')}"
          - text: ${fieldLabel('Pulse Rate')}
          - textbox "${fieldLabel('Respiratory Rate')}"
          - text: ${fieldLabel('Respiratory Rate')}
        - region "3 Conditions":
          - heading "3 Conditions" [level=2]
          - text: Years *
          - combobox:
            - combobox "From year *"
          - text: "-"
          - combobox:
            - combobox "To year *"
          - combobox "Condition 1 *"
          - text: Condition 1 *
          - combobox "Condition 2"
          - text: Condition 2
        - button "Back"
        - button "Generate":
          - img
    `)
  })

  test('marks required fields with an asterisk and leaves optional ones plain', async () => {
    await expect(field('Age Range *')).toBeVisible()
    await expect(typeahead('Condition 1 *')).toBeVisible()
    await expect(form.getByText('Years *', { exact: true })).toBeVisible() // #131: no colon
    await expect(typeahead('Gender')).toBeVisible()
    await expect(field('Height')).toBeVisible()
  })

  test('shows placeholders', async () => {
    await expect(field('Age Range *')).toHaveAttribute('placeholder', 'e.g. >=60, [50-80]')
    await expect(field('Height')).toHaveAttribute('placeholder', 'cm')
    await expect(field('BMI')).toHaveAttribute('placeholder', 'kg/m²')
    await expect(typeahead('Gender')).toHaveAttribute('placeholder', 'Search Gender')
    await expect(typeahead('Condition 1 *')).toHaveAttribute('placeholder', 'Search Condition 1')
  })

  test('lists the valid number formats, without the negative-values line', async () => {
    const { page } = session
    await page.getByRole('button', { name: 'Age Range valid formats' }).hover()
    const tooltip = page.getByRole('tooltip', { name: /^Valid format:/ })
    await expect(tooltip).toBeVisible()
    for (const line of [
      'Enter a single value',
      '> or < for greater/less than',
      '>= or <= for greater than or equal to/less than or equal to',
      '[x-y] or ]x-y[ for an interval including or excluding the endpoints',
      'E.g: >=60, [50-80]'
    ]) {
      await expect(tooltip).toContainText(line)
    }
    await expect(tooltip).not.toContainText('(-x) for negative values')
  })

  test('explains the Body measurement group limit', async () => {
    const { page } = session
    await page.getByRole('button', { name: 'Body measurement requirements' }).hover()
    const limit = ON_HANA ? 'Enter 1 or 2 of Height, Weight, and BMI.' : 'Enter up to 2 of Height, Weight, and BMI.'
    await expect(page.getByRole('tooltip', { name: limit })).toBeVisible()
  })
})

test.describe('validation', () => {
  test('shows no errors before the first Generate', async () => {
    await field('Age Range *').fill('abc')
    await field('Age Range *').fill('')
    await expect(alerts()).toHaveCount(0)
  })

  test('an empty Generate shows every required error and focuses Age Range', async () => {
    const { page } = session
    await generateButton(page).click()
    await expect(page.getByText('Age Range is required')).toBeVisible()
    await expect(page.getByText('From year is required')).toBeVisible()
    await expect(page.getByText('Condition 1 is required')).toBeVisible()
    for (const name of REQUIRED_ONLY_ON_HANA) {
      await expect(page.getByText(`${name} is required`)).toHaveCount(ON_HANA ? 1 : 0)
    }
    await expect(field('Age Range *')).toBeFocused()
    await expect(dashboardDialog(page)).toHaveCount(0)
  })

  test('after the first Generate, a field is checked again on every change', async () => {
    const { page } = session
    await generateButton(page).click()
    await field('Age Range *').fill('>=18')
    await expect(page.getByText('Age Range is required')).toHaveCount(0)
    await field('Age Range *').fill('')
    await expect(page.getByText('Age Range is required')).toBeVisible()
  })

  test('refuses a number in the wrong format', async () => {
    const { page } = session
    await field('Age Range *').fill('abc')
    await generateButton(page).click()
    await expect(page.getByText('Invalid expression. Examples: >=60, >50, [50-80], 60')).toBeVisible()
    await field('Age Range *').fill('40-60')
    await expect(page.getByText('Invalid expression. Examples: >=60, >50, [50-80], 60')).toBeVisible()
  })

  test('refuses negative values', async () => {
    const { page } = session
    await field('Age Range *').fill('-5')
    await generateButton(page).click()
    await expect(page.getByText('Negative values are not allowed for Age Range')).toBeVisible()
    await field('Age Range *').fill('[-5-10]')
    await expect(page.getByText('Negative values are not allowed for Age Range')).toBeVisible()
  })

  test('accepts the documented number formats', async () => {
    const { page } = session
    await generateButton(page).click()
    for (const value of ['60', '=60', '>60', '<80', '>=60', '<=80', '[50-80]', ']50-80[']) {
      await field('Age Range *').fill(value)
      await expect(page.getByText(/Age Range is required|Invalid expression|Negative values/)).toHaveCount(0)
    }
  })
})

test.describe('years', () => {
  test('the To year must not be before the From year, checked at once', async () => {
    const { page } = session
    await chooseYear(form, 'from', '2020')
    await chooseYear(form, 'to', '2018')
    await expect(page.getByText('To year must be greater than or equal to from year')).toBeVisible()
    await chooseYear(form, 'to', '2022')
    await expect(page.getByText('To year must be greater than or equal to from year')).toHaveCount(0)
  })

  test('changing the From year re-checks the To year', async () => {
    const { page } = session
    await chooseYear(form, 'from', '2020')
    await chooseYear(form, 'to', '2018')
    await expect(page.getByText('To year must be greater than or equal to from year')).toBeVisible()
    await chooseYear(form, 'from', '2010')
    await expect(page.getByText('To year must be greater than or equal to from year')).toHaveCount(0)
  })

  test('asks for the missing year when only one is chosen', async () => {
    const { page } = session
    await chooseYear(form, 'from', '2010')
    await generateButton(page).click()
    await expect(page.getByText('To year is required')).toBeVisible()
    await chooseYear(form, 'from', '')
    await chooseYear(form, 'to', '2020')
    await expect(page.getByText('From year is required')).toBeVisible()
  })

  test('the blank first choice clears a chosen year', async () => {
    const { page } = session
    await chooseYear(form, 'from', '2010')
    await chooseYear(form, 'to', '2020')
    await chooseYear(form, 'from', '')
    await expect(yearPicker(form, 'from')).toHaveValue('')
    await generateButton(page).click()
    await expect(page.getByText('From year is required')).toBeVisible()
  })
})

test.describe('Body measurement group', () => {
  test('disables the third field once two are filled, and says why', async () => {
    const { page } = session
    await field('Height').fill('>150')
    await field('Weight').fill('<90')
    await expect(field('BMI')).toBeDisabled()
    await field('BMI').hover({ force: true })
    await expect(
      page.getByRole('tooltip', {
        name: 'Only 2 of the three fields (Height, Weight, BMI) can be filled in at the same time.'
      })
    ).toBeVisible()
  })

  test('enables it again when one of the two is cleared', async () => {
    await field('Height').fill('>150')
    await field('Weight').fill('<90')
    await expect(field('BMI')).toBeDisabled()
    await field('Weight').fill('')
    await expect(field('BMI')).toBeEnabled()
  })
})

test.describe('typeahead fields', () => {
  test('list the values when focused', async () => {
    const { page } = session
    await typeahead('Gender').click()
    const list = page.getByRole('listbox')
    await expect(list.getByRole('option', { name: 'FEMALE', exact: true })).toBeVisible()
    await expect(list.getByRole('option', { name: 'MALE', exact: true })).toBeVisible()
  })

  test('can be used with the keyboard', async () => {
    const { page } = session
    await typeahead('Gender').click()
    await expect(page.getByRole('listbox').getByRole('option', { name: 'MALE', exact: true })).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(typeahead('Gender')).toHaveValue('MALE')
  })

  test('Escape closes the list', async () => {
    const { page } = session
    await typeahead('Race').click()
    await expect(page.getByRole('listbox')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
  })

  test('says when nothing matches', async () => {
    const { page } = session
    await typeahead('Race').fill('zzzz')
    await expect(page.getByRole('listbox').getByText('No results')).toBeVisible()
  })

  test('a strict field refuses text that was not picked from the list', async () => {
    const { page } = session
    await typeahead('Gender').fill('xyz')
    await page.keyboard.press('Escape')
    await generateButton(page).click()
    await expect(page.getByText('Please select a Gender from the dropdown')).toBeVisible()
  })

  test('a picked condition fills the field and offers Exclude descendants', async () => {
    const { page } = session
    await pickOption(page, typeahead('Condition 1 *'), 'bronch', /Acute bronchitis/)
    await expect(typeahead('Condition 1 *')).toHaveValue(pickedCondition)
    await expect(form.getByRole('checkbox', { name: 'Exclude descendants' })).not.toBeChecked()
  })

  test('a condition accepts free text', async () => {
    const { page } = session
    await typeahead('Condition 1 *').fill('Atrial fibrillation')
    await page.keyboard.press('Escape')
    await expect(form.getByRole('checkbox', { name: 'Exclude descendants' })).toBeVisible()
    await generateButton(page).click()
    await expect(page.getByText('Condition 1 is required')).toHaveCount(0)
    await expect(page.getByText(/Please select a Condition 1/)).toHaveCount(0)
  })
})

test.describe('keys and Back', () => {
  test('Enter in a field does not submit', async () => {
    const { page } = session
    await field('Age Range *').fill('>=18')
    await field('Age Range *').press('Enter')
    await expect(page.getByText('Condition 1 is required')).toHaveCount(0)
    await expect(dashboardDialog(page)).toHaveCount(0)
  })

  test('Back returns to the wizard list and clears the form', async () => {
    const { page } = session
    await field('Age Range *').fill('>=18')
    await form.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Select Calculate Incidence wizard' })).toBeVisible()
    await page.getByRole('button', { name: 'Select Calculate Incidence wizard' }).click()
    await expect(field('Age Range *')).toHaveValue('')
  })

  test('Back to wizard selection returns to the wizard list', async () => {
    const { page } = session
    await page.getByRole('button', { name: 'Back to wizard selection' }).click()
    await expect(page.getByRole('button', { name: 'Select Calculate Incidence wizard' })).toBeVisible()
  })
})

test.describe('structure after an empty Generate and when filled', () => {
  test('after an empty Generate, each error sits under its field', async () => {
    await generateButton(session.page).click()
    // #131: label after its field, no colon; see 'has the form structure of the original'.
    await expect(form).toMatchAriaSnapshot(`
      - form "Calculate Incidence form":
        - region "1 Person":
          - heading "1 Person" [level=2]
          - textbox "Age Range *"
          - text: Age Range *
          - button "Age Range valid formats"
          - alert: Age Range is required
          - combobox "${fieldLabel('Gender')}"
        - region "2 Measurement"
        - region "3 Conditions":
          - heading "3 Conditions" [level=2]
          - text: Years *
          - combobox
          - text: "-"
          - combobox
          - alert: From year is required
          - combobox "Condition 1 *"
          - text: Condition 1 *
          - alert: Condition 1 is required
          - combobox "Condition 2"
        - button "Back"
        - button "Generate"
    `)
  })

  test('when filled, shows the values, the group limit and Exclude descendants', async () => {
    const { page } = session
    await field('Age Range *').fill('>=18')
    await typeahead('Gender').click()
    await page.getByRole('option', { name: 'FEMALE', exact: true }).click()
    await field('Height').fill('>150')
    await field('Weight').fill('<90')
    await chooseYear(form, 'from', '2000')
    await chooseYear(form, 'to', '2020')
    await pickOption(page, typeahead('Condition 1 *'), 'bronch', /Acute bronchitis/)
    // #131: label after its field, no colon; a chosen year shows in its named select.
    await expect(form).toMatchAriaSnapshot(`
      - form "Calculate Incidence form":
        - region "1 Person":
          - heading "1 Person" [level=2]
          - textbox "Age Range *": ">=18"
          - text: Age Range *
          - button "Age Range valid formats"
          - combobox "${fieldLabel('Gender')}": FEMALE
          - text: ${fieldLabel('Gender')}
          - combobox "${fieldLabel('Ethnicity')}"
        - region "2 Measurement":
          - heading "2 Measurement" [level=2]
          - heading "${bodyMeasurementHeading}" [level=3]
          - button "Body measurement requirements"
          - textbox "Height": ">150"
          - text: Height
          - button "Height valid formats"
          - textbox "Weight": <90
          - text: Weight
          - button "Weight valid formats"
          - textbox "BMI" [disabled]
          - text: BMI
          - button "BMI valid formats"
        - region "3 Conditions":
          - heading "3 Conditions" [level=2]
          - text: Years *
          - combobox:
            - combobox "From year": "2000"
          - text: "-"
          - combobox:
            - combobox "To year": "2020"
          - combobox "Condition 1 *": ${pickedCondition}
          - text: Condition 1 *
          - checkbox "Exclude descendants" [checked=false]
          - text: Exclude descendants
          - combobox "Condition 2"
        - button "Back"
        - button "Generate"
    `)
  })
})

test.describe('server answers', () => {
  test('a condition searches the configured attribute with the typed text', async () => {
    const { page } = session
    const search = page.waitForRequest(
      request => request.url().includes('/services/values') && request.url().includes('searchQuery=asth')
    )
    await typeahead('Condition 1 *').fill('asth')
    const url = new URL((await search).url())
    expect(url.searchParams.get('attributePath')).toBe(
      ON_HANA
        ? 'patient.interactions.conditionoccurrence.attributes.conditionconceptname'
        : 'patient.interactions.conditionoccurrence.attributes.wizard_condition_concept_search'
    )
    expect(url.searchParams.get('attributeType')).toBe('text')
  })

  test('shows "Data source unavailable" when the data sources cannot be loaded (faked)', async () => {
    const { page } = session
    await page.route('**/WebAPI/source/sources**', route => route.fulfill({ status: 500, body: 'Faked failure' }))
    await loadWizardPage(page)
    await page.getByRole('button', { name: 'Select Calculate Incidence wizard' }).click()
    await expect(page.getByRole('textbox', { name: 'Data source' })).toHaveValue('Data source unavailable')
  })
})
