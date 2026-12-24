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

- Node.js 24 (see `plugins/ui/.nvmrc`; the tests need it)
- bun

### Local Development

```bash
# Install dependencies
bun install

# Start development server (port 8084)
bun start

# Build for production
bun run build

# Build for development
bun run build:dev

# Lint code
bun run lint

# Format code
bun run format

# Test
bun run test
```

### Local Testing with Portal (Recommended)

The preferred development workflow is to build and copy files into the local Trex resources directory:

1. Build the app: `bun run build`
2. The production build outputs to `../../resources/wizards/` which Trex serves directly
3. Access via portal at `/researcher/wizards`
4. Rebuild after changes with `bun run build`

This ensures styles and behavior match production exactly. The `bun start` dev server may have CSS differences due to Vite's dev mode style injection.

### Alternative: Dev Server

1. Start the wizards dev server: `bun start`
2. Use import-map-overrides browser extension to point to localhost:8084
3. Access via portal at `/researcher/wizards`

Note: Dev server styles may differ from production.

## Build Output

- **Development**: `dist/lifecycles.js`
- **Production**: `../../resources/wizards/lifecycles.js`

## Portal Integration

The app is registered in the portal via `REACT_APP_PLUGINS` configuration:

```json
{
  "enabled": true,
  "type": "app",
  "featureFlag": "wizards",
  "name": "Wizards",
  "pluginPath": "/resources/wizards/lifecycles.js",
  "requiredRoles": ["RESEARCHER"],
  "route": "wizards"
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
- **Authentication**: Handled by portal (OIDC)
- **Authorization**: RESEARCHER role required

## CDW Configuration

For customizing wizards to work with different CDW configurations (e.g., HANA Lean), see [CONFIGURATION.md](CONFIGURATION.md).

## Related Documentation

- [PRD: Wizards Single-SPA App](docs/projects/2026-01-19_1633_cohort-explorer-scenarios/1633-prd.md)
- [Implementation Plan](docs/projects/2026-01-19_1633_cohort-explorer-scenarios/plan-implementation.md)
