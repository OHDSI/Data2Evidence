# `@d2e/ui`

Vue 3 and Vuetify components for D2E, with the design tokens from the D2E
design system. The Atlas apps (the data-quality plugin today) take this
library as a `file:` dev dependency and import its built `dist/`. The vue-mri
application still reads the source through aliases in
`apps/vue-mri-ui-lib/vite.config*.ts`.
The datasource application also reads the source, through aliases in its own
vite and vitest configs. The Atlas account plugin does the same, through
aliases in `subplugins/account/vite.resolve-deps.ts`.

## Consuming the built package

An app lists `"@d2e/ui": "file:../../libs/d2e-ui"` in `devDependencies` and
imports the built package:

```ts
import { D2eButton, D2eDialog } from "@d2e/ui";
import "@d2e/ui/tokens.css";
import "@d2e/ui/style.css"; // component styles — required for the built package
```

`style.css` holds the scoped SFC styles of the components. The app must import
it next to `tokens.css`.

A change to the library needs `npm run build` in `libs/d2e-ui` before an app
build or test. `npm run build` in `plugins/atlas` does it first.

`vue` and `vuetify` are peer dependencies and are never bundled. Components
import the Vuetify pieces they use, so a consumer does **not** need
`vite-plugin-vuetify`.

## Commands

```bash
npm ci                 # install the dependencies
npm run build          # dist/index.js, dist/index.css, dist/types
npm run verify:dist    # checks exports and that peers stayed external
npm run test           # unit tests
npm run tokens:build   # write src/tokens/tokens.css from src/tokens/tokens.ts
npm run tokens:check   # fail if tokens.css is not current
```

## How to look at the components

Read [explorer/README.md](./explorer/README.md). The explorer is a separate
npm sub-project, because Histoire needs a different vite version from the
library.

## Tokens

`src/tokens/tokens.ts` is the source of truth. `src/tokens/tokens.css` is
generated — do not edit it. `src/tokens/theme.ts` builds the Vuetify theme
from the same tokens.
