# Refactor snapshots

These tests were written for the port of the wizards plugin from React to Vue (#3678). They check that the Vue version renders and sends the same as the React version did. They do not test behaviour: the wizard's behaviour is tested in `src/components/__tests__/` and `src/composables/__tests__/`.

## How the technique works

1. While both versions existed, the same tests ran against the React components and saved what they produced in `__snapshots__/`.
2. The tests then ran against the Vue components and compared the output with those files. Any difference was either a mismatch to fix or a deliberate change, which was then re-recorded.
3. React has since been removed. The files are now a fixed record of the agreed output, and the tests compare today's Vue output with it.

Each test uses Vitest's `toMatchFileSnapshot`. When a file is missing, Vitest writes it. When it exists, the output must match it exactly.

## What is compared

| Test file                               | Snapshot files                                                                       | What they hold                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `StepForm.refactor.test.ts`             | `stepForm.initial.html`, `stepForm.errors.html`, `stepForm.filled.html`              | The form's HTML: when first shown, after an empty Generate, and filled in with the group limit reached        |
| `StepForm.refactor.test.ts`             | `stepForm.dashboard-payload.json`, `stepForm.submitted-form-data.json`               | What Generate builds, and the form values it collects, including empty and group-limited fields               |
| `WizardDashboardModal.refactor.test.ts` | `dashboardModal.*.html` (5), `dashboardIframe.error.html`                            | The "Generating dashboard" dialog at each stage, on error and when ready, and the dashboard frame's own error |
| `contract.refactor.test.ts`             | `contract/wizards-config/*.json` (5), `contract/wizards-config-hana-lean/*.json` (8) | For every shipped wizard, the link and the bookmark and dashboard data built from a fixed set of answers      |

## Where each file came from

- `dashboardModal.*.html`, `dashboardIframe.error.html` and the two `stepForm.*.json` files: recorded from React.
- `stepForm.*.html`: recorded from React, then re-recorded from Vue for the field redesign in data2evidence/project#131.
- `contract/`: recorded during the port. The code they call, `src/utils/deepLinks.ts`, was not changed by the port.

## Why the HTML is cleaned first

`markup.ts` cleans the HTML before it is compared, so that differences that do not change the page are ignored:

- Vue's placeholder comments, such as `<!--v-if-->`, are removed.
- Attributes are sorted by name.
- The `value` attribute of inputs and selects is removed. It only holds the starting value; the behaviour tests check the real values.
- Spacing inside `class` lists is tidied.

## When a test fails

- If the change was intended, for example a restyle or a library upgrade, re-record the file with `npx vitest run -u` and check the diff before committing it.
- If the change was not intended, it is a bug in the change.

## Plan

For now these tests run with `npm test`, so any change to the output shows up. Before #3678 merges, they move to their own command, and `npm test` runs only the behaviour tests. Once React is no longer needed as a reference, this folder can be removed.
