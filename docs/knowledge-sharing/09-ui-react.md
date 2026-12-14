# ui-react, the portal component library

> Time in session: 10 minutes

`ui-react` is the React component library for new portal screens. If your ticket touches portal UI, you use it.

## 1. What it is

`ui-react` lives in `plugins/ui/libs/ui-react`. It is React 18 on top of MUI v5. It implements the D2E Design System in Figma (file key `lpbqxd8B0OkRKH9kJoCCEa`).
MUI does behaviour and accessibility. `ui-react` adds the D2E look.
Names are plain (`Button`, not `D2eButton`). CSS classes and variables keep the `.d2e-*` and `--d2e-*` prefix. They are shared with the Vue library `@d2e/ui` in `plugins/ui/libs/d2e-ui`.

The portal has three older ways to build a screen. Do not use them for new code:

- `@portal/components`, the old React library. About 115 portal files still import it.
- `<d4l-*>` web components. A few portal files still use them.
- Raw MUI styled per screen. Keep it for layout parts like `Box` and `Stack`.

About 20 portal files use `ui-react` today, mostly the admin pages. See [10-admin-portal.md](10-admin-portal.md).

## 2. How it works end to end

```mermaid
flowchart LR
  FIG[Figma<br/>D2E Design System] -.design source.-> TS[tokens.ts]
  TS -->|tokens:build| CSS[tokens.css<br/>--d2e-* variables]
  TS --> THEME[buildMuiTheme]
  COMP[src/components<br/>Name.tsx + Name.scss] -->|vite build| DIST[dist/index.js<br/>dist/index.css]
  CSS --> PORTAL[Portal app]
  DIST --> PORTAL
  THEME --> PORTAL
  PORTAL -->|nx build portal| OUT[plugins/ui/resources/portal]
```

1. `src/tokens/tokens.ts` holds colours, spacing, radius and type. It is the source of truth.
2. `bun run tokens:build` writes `src/tokens/tokens.css` from it. That file is generated. Do not edit it.
3. Each component is `Name.tsx` plus `Name.scss`. The SCSS uses `var(--d2e-*)` tokens.
4. `bun run build` makes `dist/index.js`, one `dist/index.css` and the types. React, MUI and emotion are not bundled. They are peer dependencies.
5. The portal depends on `"ui-react": "workspace:*"`. It loads `ui-react/tokens.css` and `ui-react/style.css` once, in `apps/portal/src/index.tsx`.
6. A redesigned page wraps itself in `<ThemeProvider theme={buildMuiTheme()}>`, so the MUI parts get the D2E palette. The portal root still uses its own older theme in `apps/portal/src/theme.ts`.
7. The portal's nx `build`, `test`, `start` and `lint` targets depend on the `ui-react` build. So `bun nx build portal` builds the library first.

## 3. Demo steps

1. Run Storybook: `cd plugins/ui/libs/ui-react && bun run storybook`, open `http://localhost:6007`.
2. Open Foundations, Overview. Say: this is every component we have. If it is not here, ask before you build it.
3. Open Inputs, Button, Showcase. Point at the variants and the four sizes. Show that `danger` is a red text button and `danger-solid` is filled.
4. Open the Button frame in the Figma design system next to it. Say: Figma is the design source, Storybook is where we check it.
5. In the local portal, open the admin Data sources page. Find the page header, tabs, table with grouped rows and pagination on screen.
6. Open `DataSourcesPage.tsx` and show the import block from `"ui-react"`. Every part on screen comes from there.

About 10 minutes.

## 4. Code map

All paths are under `plugins/ui`.

**The library**

| Path | What it does |
|---|---|
| `libs/ui-react/src/index.ts` | The public API. If it is not exported here, the portal cannot use it. |
| `libs/ui-react/src/components/` | Components, their SCSS, stories, and size and variant maps (`buttonVariants.ts`, `dialogSizes.ts`). |
| `libs/ui-react/src/tokens/tokens.ts` | Token values. Edit this, not `tokens.css`. |
| `libs/ui-react/src/tokens/theme.ts` | `buildMuiTheme`, the MUI theme built from the tokens. |
| `libs/ui-react/src/components/filterEngine.ts`, `useFilters.ts` | Headless filter model behind `FilterPanel`. Well tested in `filter-engine.test.ts`. |
| `libs/ui-react/src/__tests__/` | Vitest unit tests. |
| `libs/ui-react/.storybook/` | Storybook config. `preview.tsx` uses the same theme and tokens as the app. |
| `libs/ui-react/scripts/` | `build-tokens.ts` and `verify-dist.mjs`. |
| `libs/ui-react/CLAUDE.md` | Conventions, the Figma workflow, and traps the team has hit. Read it before you change a component. |

**Where the portal uses it**

| Path | What it does |
|---|---|
| `apps/portal/src/index.tsx` | Loads `tokens.css` and `style.css` once. |
| `apps/portal/package.json` | `workspace:*` dependency, nx `dependsOn`, Jest maps `ui-react/*.css` to `identity-obj-proxy`. |
| `apps/portal/src/plugins/SystemAdmin/StudyOverview/DataSourcesPage/DataSourcesPage.tsx` | Reference page: `PageCard`, `PageHeader`, `Tabs`, `Table` with `TableExpandableRow` and `TableSubRow`, `Pagination`. |
| `apps/portal/src/plugins/SystemAdmin/UserOverview/UserOverview.tsx` | Reference for `FilterPanel` and `useFilters`. |
| `apps/portal/src/plugins/SystemAdmin/StudyOverview/ManageMetadataDialog/` | Reference for `Dialog`, including the error `banner`. |
| `apps/portal/src/contexts/app-context/states/translation-state.ts` | English UI text. German and Chinese are in `apps/portal/public/translations/de.json` and `zh.json`. |

## 5. Run and debug locally

All commands run inside `plugins/ui/libs/ui-react`, unless noted.

```bash
bunx tsc --noEmit -p tsconfig.json
bun run build          # dist/index.js, dist/index.css, types
bun run verify:dist    # exports are there, peers are not bundled
bun run test           # vitest
bun run tokens:check   # only if you changed tokens.ts
bun run storybook      # http://localhost:6007

cd plugins/ui && bun nx build portal --skip-nx-cache   # then the portal
```

- Portal still shows the old component: you did not rebuild. The portal uses `dist/`. Run the portal build above.
- To see your build in the local docker stack, the `plugins/ui/resources` mount must be on. It is commented out by default in `docker-compose-local.yml` ("For local ui development only").
- A Tooltip around your component does not show, or a Menu or Snackbar transition breaks: the component needs `forwardRef` and must spread `...rest` onto its MUI root.

## 6. Traps for new developers

- **CI does not run the library's own checks.** A change in `libs/ui-react` triggers the portal front-end job, which only runs `portal:test`. Vitest, `tokens:check` and `verify:dist` for `ui-react` run nowhere. Run them yourself. Proof: `.github/workflows/ui-alp-portal-test-fe.yml`. The `tokens:check` in `ui-test-vue.yml` is for `libs/d2e-ui` only.
- **Do not edit `tokens.css`.** The next `tokens:build` overwrites it. Change `tokens.ts`, regenerate, and commit both. Keep the values in sync with `libs/d2e-ui`. Proof: `scripts/build-tokens.ts`.
- **`danger` is not red-filled.** It is a red text button. Use `danger-solid` for a filled one. Proof: `VARIANT_MAP` in `components/buttonVariants.ts`.
- **`Dialog` does not close on backdrop click.** `closeOnBackdrop` is `false` by default. `busy` locks the close button and Esc. `confirmOnClose` asks "Discard changes?" before `onClose` runs. Proof: `components/Dialog.tsx`.
- **Menu SCSS nested under the component does not match.** Menus and dropdowns render in a portal at the end of the page. Use top-level selectors. Proof: `CLAUDE.md`, "Visual-comparison protocol".
- **The Figma spec text does not hold icon colours.** The colour is inside the SVG asset. When the numbers and the Figma screenshot disagree, the screenshot wins. Proof: `CLAUDE.md`, "Traps we have actually hit".
- **Running `bun run build` from the wrong folder.** At the repo root it builds something else. `cd` into `libs/ui-react` first. Proof: `CLAUDE.md`, "Verification loop".

## 7. Good first tasks

Suggestions only. These are not existing tickets.

1. Add a step to `ui-alp-portal-test-fe.yml` that runs `ui-react` `test`, `tokens:check` and `verify:dist`.
2. Move one small screen from `@portal/components` to `ui-react`. Copy the structure of `DataSourcesPage.tsx`.
3. Add a unit test for a component that has none in `src/__tests__/`, for example `PageHeader`, `Toolbar` or `SplitButton`.
4. Replace the remaining `<d4l-*>` tags in one portal file with `ui-react` components.

## Recipe: add or change a component

The design source is Figma. The rules are in `plugins/ui/libs/ui-react/CLAUDE.md`. Read both first.

1. Check Storybook and `src/index.ts`. If a similar component exists, extend or compose it. `SplitButton` is two `Button`s.
2. Open the Figma node. Take a screenshot of it. That image is the target, not just the numbers.
3. Create `Name.tsx`, `Name.scss` and `Name.stories.tsx` in `src/components`.
4. Wrap the MUI component. Use `forwardRef` and spread `...rest` onto it. If the name clashes with MUI, import the MUI one as `MuiName`.
5. Style with `var(--d2e-*)` tokens and doubled class selectors (`.d2e-button.d2e-button`) so they win over MUI.
6. Icons come from `@mui/icons-material`, one import per icon. No new `.svg` files.
7. Export the component and its props type from `src/index.ts`. Add the name to `EXPECTED` in `scripts/verify-dist.mjs`.
8. Stories: one `Showcase` with every variant labelled, and one args-driven `Playground`.
9. Compare with Figma side by side in Storybook. Then run the loop in section 5.
10. Commit as `feat(ui-react): ...` or `fix(ui-react): ...`.

If Figma shows something off the design system (odd padding, a colour not in the palette, a non-standard button height), ask design before you copy it.
