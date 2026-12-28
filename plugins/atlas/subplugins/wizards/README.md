# Wizards Single-SPA App

A micro-frontend application for guided, step-by-step workflows for creating cohorts and analyses in Data2Evidence (D2E).

## Overview

The Wizards app provides template-based cohort creation with a 4-step guided workflow:

1. Wizard Selection - Choose analysis type
2. Introduction - Review wizard details
3. Form Entry - Configure parameters
4. Results - View summary and deep links

## Tech Stack

- Vue 3 with Pinia (state) and Vuetify / `@d2e/ui` components
- TypeScript
- Single-SPA via `single-spa-vue` (micro-frontend framework)
- Vite (build tool), Vitest (tests)

## Development

### Prerequisites

- Node.js 22
- npm

### Local Development

```bash
# Install dependencies
npm install --legacy-peer-deps

# Start development server (port 8084)
npm start

# Build for production
npm run build

# Build for development
npm run build:dev

# Lint code
npm run lint

# Format code
npm run format

# Test
npm test
```

### Local Testing in Atlas

1. Run `scripts/build-atlas.sh` from the repository root. It builds this app to `dist/` before the `plugins/atlas` install.
2. The `plugins/atlas` postinstall copies `dist/` to `resources/atlas/plugins/wizards/`. Trex serves it at `/atlas/plugins/wizards/`.
3. Open Atlas. The app mounts as the "Wizard" analysis tab.

## Build Output

- `dist/index.system.js` (SystemJS format), in development and production builds.

## Atlas Integration

The app is registered as an Atlas3 plugin in `plugins/atlas/plugins.standalone.json` and `charts/d2e-services/files/atlas-plugins.json`:

```json
{
  "id": "wizards",
  "entryPoint": "wizards/index.system.js"
}
```

## Directory Structure

```
wizards/
├── src/
│   ├── lifecycles.ts       # Single-SPA entry point
│   ├── main.ts             # Standalone development entry (index.html)
│   ├── App.vue             # Root component
│   ├── stores/             # Pinia stores (wizard state, portal props)
│   ├── composables/        # Form state and dashboard flow
│   ├── components/         # UI components
│   ├── __tests__/          # Shared test helpers, and the refactor snapshots (see refactor-snapshots/README.md)
│   ├── config/             # Wizard definitions
│   ├── types/              # TypeScript types
│   └── utils/              # Helper functions
├── vite.config.ts          # Vite configuration
├── tsconfig.json           # TypeScript configuration
└── package.json            # Dependencies
```

## Architecture

- **Single-SPA Integration**: Exports bootstrap, mount, unmount and update lifecycle functions; update keeps the mount props (see `src/utils/parcelLifecycles.ts`)
- **State Management**: Pinia (`src/stores/`)
- **Form Handling**: `useWizardForm` (`src/composables/useWizardForm.ts`)
- **Authentication**: Handled by the Atlas3 host, which passes `getToken` in the mount props
- **Authorization**: lists only the datasets where the user has the STUDY_RESEARCHER role (src/api/atlasSourceApi.ts)

## CDW Configuration

For customizing wizards to work with different CDW configurations (e.g., HANA Lean), see [CONFIGURATION.md](CONFIGURATION.md).

## Related Documentation

- [PRD: Wizards Single-SPA App](docs/projects/2026-01-19_1633_cohort-explorer-scenarios/1633-prd.md)
- [Implementation Plan](docs/projects/2026-01-19_1633_cohort-explorer-scenarios/plan-implementation.md)
