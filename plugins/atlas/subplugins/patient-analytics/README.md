# Patient Analytics

> A Vue 3 project built with Vite

## Requirements

- Node v14+
- npm

## Project setup

```
npm install --legacy-peer-deps
```

### Compiles and hot-reloads for development

Uses Vite dev server with fast HMR (Hot Module Replacement):

```
npm run serve
```

### Compiles and minifies for production

Vite optimized production build:

```
npm run build:atlas-native # Atlas plugin bundle -> dist-atlas-native/index.system.js
npm run build           # Standard production build -> dist/
npm run build:local     # Build with localhost host
npm run build:watch     # Build in watch mode (for local single-spa dev)
```

### Serve lifecycles for local single-spa development

To develop with import map overrides (loading the app inside the portal instead of standalone):

```
npm run dev
```

This starts a watch build + preview server on `http://localhost:8085`, serving `lifecycles.js` for the portal's import map to consume.

### Lints and fixes files

```
npm run lint
```

### Run your unit tests

Uses Vitest (Vite-native test runner):

```
npm run test:unit       # Run unit tests
npm run test:ci         # Run tests with coverage
```

## Configuration

### Theme Configuration

The application has a single theme. There is no theme switch and no
`applyTheme()` call — the Atlas theme was removed.

Colours come from two places:

- `src/styles/themes/_main.scss` defines the `--color-*` palette on `:root`.
  Both entry points (`src/main.ts`, `src/lifecycles.ts`) import it directly.
- `src/plugins/vuetify.ts` builds the Vuetify `d2e` theme from the design
  tokens in `@d2e/ui` (`buildD2eVuetifyOptions()` plus `@d2e/ui/tokens.css`).

`@d2e/ui` is a `file:` dev dependency. The app imports the built `dist/` of
`plugins/atlas/libs/d2e-ui`. Run `npm ci && npm run build` in that
folder first (or `npm run build` in `plugins/atlas`).

New styles should use the `@d2e/ui` tokens. The `--color-*` palette is a
legacy layer that is being retired; see
`docs/projects/vue-mri-ui/design-system/TOKEN-AUDIT-2026-09-01.md` in the
workspace for the consolidation plan.

## Local Development Setup

### SSL Certificate Setup for shinylive Dashboards

To avoid SSL warnings and enable shinylive dashboards to work properly in local development:

1. **Extract Caddy root certificate:**
   ```bash
   docker cp alp-caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
   ```

2. **Install certificate on macOS:**
   - Find and click on `caddy-root.crt` file
   - Install in Keychain Access
   - Double click `D2E Local CA - 2024 ECC Root`
   - Expand `Trust` section
   - For `When using this certificate`: select **Always Trust**

3. **Restart Chrome:**
   - Warning page should not appear when accessing `localhost:41100`
   - Shinylive dashboards will now work without SSL errors

**Why this is needed:** Shinylive and modern browser features require valid HTTPS. D2E uses Caddy with self-signed certificates locally, which browsers don't trust by default.

### Develop in Atlas

Atlas loads this app. The portal does not load it.

1. Build the library: `cd plugins/atlas/libs/d2e-ui && npm ci && npm run build`.
2. Build this app: `npm install --legacy-peer-deps && npm run build:atlas-native`.
3. Serve it: run `npm run build` in `plugins/atlas`, or use the workspace hot deploy.

## Tech Stack

- **Vue 3** - Composition API with `<script setup>`
- **Vite** - Fast dev server and build tool
- **Vitest** - Unit testing framework
- **TypeScript** - Type safety
- **ESLint + Prettier** - Code linting and formatting

For detailed Vue 3 information, see the [Vue 3 documentation](https://vuejs.org/).
For Vite configuration, see the [Vite documentation](https://vitejs.dev/).
