import { test, expect, deleteConceptSetIfExists, finishConceptSetCreate, openAtlasDataExploration } from '../fixtures'

const TEST_NAME = 'filtering-barchart'
const CONCEPT_SET_NAME = 'Sinusitis'
const SHOULD_SKIP = false
test.fixme(SHOULD_SKIP, `${TEST_NAME} test is temporarily disabled.`)

test(TEST_NAME, async ({ page }) => {
  test.slow()
  // Sign in
  await page.goto('/d2e/portal')
  await page.locator('input[name="identifier"]').click()
  await page.locator('input[name="identifier"]').fill('admin')
  await page.locator('input[name="password"]').click()
  await page.locator('input[name="password"]').fill('Updatepassword12345')
  await page.getByRole('button', { name: 'Sign in' }).click()

  // Concept set names are unique, so a set from a failed earlier try blocks the retry.
  await deleteConceptSetIfExists(page, CONCEPT_SET_NAME)

  // Select demo dataset, open cohorts
  await openAtlasDataExploration(page)
  await page.getByTestId('explorations-new-btn').click()
  await expect(page.getByText('2,694 / 2,694')).toBeVisible()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  // Wait for chart animations to settle
  await page.waitForTimeout(500)
  await expect(page).toHaveScreenshot()

  // Add filter card
  await page.getByTitle('Add Filter Card').getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Condition Occurrence' }).click()
  await expect(page.getByText('A filter card has been added: Condition Occurrence A')).toBeVisible()
  await expect(page.locator('#pane-left')).toContainText('Condition Occurrence A')
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()

  // Create concept set
  await page.getByRole('button', { name: '+' }).click()
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('Sinusitis')
  await page.getByRole('button', { name: 'Search', exact: true }).click()

  const chronicBox = page.getByRole('row', { name: /40055000.*Chronic/ }).getByRole('checkbox')
  const acuteBox = page.getByRole('row', { name: /75498004.*Acute/ }).getByRole('checkbox')
  await expect(chronicBox).toBeVisible()
  await expect(acuteBox).toBeVisible()
  // The visible rows can be re-rendered once their record counts arrive.
  await page.waitForTimeout(500)
  await chronicBox.check()
  await acuteBox.check()
  await expect(chronicBox).toBeChecked()
  await expect(acuteBox).toBeChecked()
  await page.getByTestId('add-selected').click()
  await expect(page.getByRole('tablist').filter({ hasText: 'Selected' })).toContainText('2')
  await page.getByRole('tab', { name: /Selected/ }).click()
  await expect(page.getByRole('row').filter({ hasText: '257012' }).last()).toContainText('Chronic sinusitis')
  await expect(page.getByRole('row').filter({ hasText: '4294548' }).last()).toContainText('Acute bacterial sinusitis')

  // Save concept set
  await page.getByRole('textbox', { name: 'Name' }).fill(CONCEPT_SET_NAME)
  await page.getByRole('button', { name: 'Create' }).click()
  // The new set is selected on the card after Create, so the count drops.
  await finishConceptSetCreate(page, page.getByTitle('Condition Occurrence A -'), CONCEPT_SET_NAME)
  await expect(page.getByText('1,132 / 2,694')).toBeVisible()

  // Dismiss popover if present
  try {
    await page.mouse.move(0, 0)
    await page.locator('.modal-wrapper').click({ timeout: 3000 })
  } catch {
    // Modal not present, continue
  }

  // The success toast fades automatically, but its unread badge stays until the inbox opens.
  await expect(page.getByTestId('notification-host').getByText('Concept set created')).toBeHidden()
  const bell = page.getByTestId('notification-bell').getByRole('button')
  await bell.click()
  await expect(page.getByTestId('notification-clear')).toBeVisible()
  await expect(bell).toHaveAccessibleName('Notifications (0 unread)')
  await bell.click()
  await page.mouse.move(0, 0)
  await expect(page.getByTestId('notification-clear')).toBeHidden()
  await expect(page).toHaveScreenshot()

  // reset x2-axis
  await page.locator('div.axis-menu-button-wrapper').getByRole('button', { name: 'Basic Data Month of Birth ◢' }).click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Reset Selection').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()

  // Set X1-axis to condition concept name
  await page
    .locator('.axis-group--bottom .axis-subgroup')
    .last()
    .locator('button.axisMenuButton', { hasText: 'Gender' })
    .click()
  await page
    .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
    .getByRole('list')
    .getByText('Condition Occurrence A')
    .click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Condition concept Name').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await page.waitForTimeout(1000)

  const analyticsError = page.locator('.app-message-strip-button')
  for (let attempt = 1; (await analyticsError.isVisible()) && attempt < 3; attempt++) {
    await analyticsError.click()
    await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').click()
    await page
      .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
      .getByRole('list')
      .getByText('Condition Occurrence A')
      .click()
    await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Condition concept Name').click()
    await expect(page.locator('.loading-animation-component')).not.toBeVisible()
    await page.waitForTimeout(1000)
  }
  await expect(analyticsError).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Filter condition concept name to chronic sinusitis
  await page.getByText('All').nth(2).click()
  const conditionSearch = page
    .getByTitle('Condition Occurrence A - Condition concept Name')
    .getByPlaceholder('Enter search term')
  const chronicSinusitis = page.getByText('Chronic sinusitis - Chronic sinusitis')
  let conditionValuesLoaded = false
  for (let attempt = 0; !conditionValuesLoaded && attempt < 3; attempt++) {
    await conditionSearch.fill('')
    await conditionSearch.fill('Chronic sinusitis')
    conditionValuesLoaded = await chronicSinusitis
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(() => true)
      .catch(() => false)
    if (!conditionValuesLoaded) {
      await analyticsError.click().catch(() => {})
    }
  }
  expect(conditionValuesLoaded, 'condition concept name option').toBeTruthy()
  await chronicSinusitis.click()
  await expect(page.getByText('812 / 2,694')).toBeVisible()

  // Set X1-axis to gender
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').nth(1).click()
  await page
    .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
    .getByRole('list')
    .getByText('Basic Data')
    .click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Gender', { exact: true }).click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  // TODO: requires debugging of screenshot hence using maxDiffPixelRatio
  await expect(page).toHaveScreenshot()

  // Set Y-axis to month of birth
  await page.locator('.axis-group--top').getByRole('button', { name: 'Basic Data Patient Count ◢' }).click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Basic Data').click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Month of Birth').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Set Y-axis to patient count
  await page.locator('.axis-group--top').getByRole('button', { name: 'Basic Data Month of Birth ◢' }).click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Basic Data').click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Patient Count').click()

  // Set X1-axis to condition concept name
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').nth(1).click()
  await page
    .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
    .getByRole('list')
    .getByText('Condition Occurrence A')
    .click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Condition concept Name').click()

  // Remove condition concept name value in filter card
  await page.getByTitle('Condition Occurrence A - Condition concept Name').locator('i').click()

  // Set X2-axis to race concept id
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').first().click()
  await page
    .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
    .getByRole('listitem')
    .filter({ hasText: 'Basic Data' })
    .last()
    .click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Race concept id').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Set X2-axis to year of birth with bin size of 50
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').first().click()
  await page
    .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
    .getByRole('listitem')
    .filter({ hasText: 'Basic Data' })
    .last()
    .click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Year of Birth').click()
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.binningButton').first().click()
  await page.getByRole('textbox', { name: 'Size of the Bins' }).fill('50')
  await page.getByRole('textbox', { name: 'Size of the Bins' }).press('Enter')
  await page.locator('.modal-wrapper').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Reset X2-axis
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').first().click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Reset Selection').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Set X3-axis attribute (was rendered as last bottom axis; originally captioned "stacked chart")
  await page.locator('.axis-group--bottom .axis-subgroup').last().locator('button.axisMenuButton').last().click()
  await page
    .locator('div.dropdownmenu-container .menuWrapper:not(.closed)')
    .getByRole('listitem')
    .filter({ hasText: 'Basic Data' })
    .last()
    .click()
  await page.locator('div.dropdownmenu-container .menuWrapper:not(.closed)').getByText('Month of Birth').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Set month of birth to 11 in filter card
  const monthOfBirthFilter = page.getByTestId('pa-filter-card-patient').getByTitle('Basic Data - Month of Birth')
  await expect(monthOfBirthFilter).toBeVisible()
  await monthOfBirthFilter.click()
  await monthOfBirthFilter.getByRole('textbox').fill('11')
  await monthOfBirthFilter.getByRole('textbox').press('Enter')
  await expect(page.getByText('115 / 2,694')).toBeVisible()
  await expect(page).toHaveScreenshot()

  // Remove condition occurrence filter card
  await page.locator('span[title="Select Filter Attributes"]').nth(1).click()
  await page.getByRole('menuitem').getByText('Remove Filter Card').click()
  await expect(page.getByText('247 / 2,694')).toBeVisible()
  await expect(page).toHaveScreenshot()

  // Switch to list view
  await page.locator('button.chartButton').nth(1).click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await page.getByRole('cell', { name: 'Person id' }).locator('span').nth(1).click()
  await page.getByText('Sort Ascending').click()
  // Sorting re-fetches the patient list; wait for the loader to clear.
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  // The patient list columns differ per data model, so check the first sorted row instead of a screenshot.
  const firstPatientRow = page.getByRole('table').getByRole('row').nth(2)
  await expect(firstPatientRow.getByRole('cell').first()).toHaveText('7')

  // Export to ZIP file
  await page.locator('.download-menu-container').getByTitle('Export to File').click()
  await page.getByRole('menuitem').getByText('Export to ZIP File').click()
  await expect(page.getByText('ZIP file exported successfully')).toBeVisible()
  await expect(page.getByText('ZIP file exported successfully')).toBeHidden()

  // Switch to chart view
  await page.locator('button.chartButton').first().click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()

  // Reset filter card
  await page.getByRole('button', { name: '↺' }).click()
  // The redesigned reset dialog is a D2eDialog whose confirm button carries a
  // test id, not a title attribute - :title moved onto the dialog itself.
  await page.getByTestId('pa-reset-dialog-confirm-btn').click()
  await expect(page.locator('.loading-animation-component')).not.toBeVisible()
  await expect(page).toHaveScreenshot()
})
