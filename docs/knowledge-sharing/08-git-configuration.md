# Git configuration

> Time in session: 4 minutes

## 1. What it is

D2E can copy ("mirror") saved work to a git repository, and it can read templates from git repositories.

**Git configuration is duplicated in D2E. Different features each have their own git configuration, stored and read in different places.**
There is no single "git settings" module. Before you change anything, find out which feature you are working on and use its part below.

All features use the same library, `isomorphic-git` (git written in JavaScript, no `git` binary needed).
A PAT (personal access token) is the password that lets D2E push to a private repo.

## 2. How it works end to end

```mermaid
flowchart LR
  UI[Setup page: Git configuration] -->|PUT /system-portal/config| PC[(portal.config)]
  PC -->|dataflow-git-config| DF[jobplugins: DataTransformationService]
  PC -->|notebook-git-config| NB[portal: NotebookService]
  AS[(notebook.app_settings)] -->|notebook-git-config| NG[notebook_git: notebook-git-api]
  ENV[env variables] -->|NOTEBOOK_GIT_PAT| NG
  ENV -->|template repo URLs| DF & NB & NG & T[other template readers]
  DF & NB & NG --> R[(git repos)]
```

1. An admin saves repo URL, token and branch on the Setup page. The page writes two rows to table `portal.config`.
2. When a user saves a Data Transformation flow, `jobplugins` reads row `dataflow-git-config` and pushes `flows/<canvasId>.json`.
3. When a user saves a notebook in the older portal notebooks, `portal` reads row `notebook-git-config` and pushes `notebooks/<notebookId>.json`.
4. The newer notebook plugin has its own function. It does **not** read `portal.config`. It reads another table and an env variable.
5. Template repos are read-only. Their URL and branch come only from env variables.
6. If a config is missing, the feature skips git and still saves to the database. Git is a copy, not the main store.

## 3. Demo steps

1. Log in as admin. Open Setup, then "Git configuration". Point at the two blocks: "Dataflow Git Configuration" and "Notebook Git Configuration". Say: these are features A and B only.
2. Point at the token field. After a reload the browser does not get the token back. The API sends the text `***REDACTED***` instead.
3. Open the dataflow repo in the browser. Show one file `flows/<canvasId>.json` and its commit message.
4. Say in one sentence: the newer notebook plugin (C) and all template repos (D) are not on this page.

## 4. Code map, per feature

### Overview: who owns which git configuration

| Feature | What git is used for | Where config is entered | Where it is stored | Where the token comes from | Code entry point |
|---|---|---|---|---|---|
| A. Dataflow mirror | Push flow canvases, sync back from repo | Setup page, first block | `portal.config`, type `dataflow-git-config` | Same row, field `pat` | `DataTransformationService.getMainGit` |
| B. Portal notebook mirror (older notebooks) | Push notebooks, sync back from repo | Setup page, second block | `portal.config`, type `notebook-git-config` | Same row, field `pat` | `NotebookService.getMainGit` |
| C. Notebook mirror for the newer notebook plugin | Same idea, for the Atlas notebook store | No UI yet | `notebook.app_settings`, key `notebook-git-config` | Env `NOTEBOOK_GIT_PAT` only | `loadGitConfig` in `plugins/notebook_git/notebook-git-api/config.ts` |
| D. Template repos | Read templates (flows, notebooks, dashboards, studies, result viewers) | No UI | Env variables | No token (C reuses `NOTEBOOK_GIT_PAT`) | See part D |

### Shared pieces (used by A and B)

| Path | What it does |
|---|---|
| `plugins/ui/apps/portal/src/plugins/Setup/GitConfig/GitConfig.tsx` | The form. `handleSave` always writes both config types in one call. |
| `plugins/ui/apps/portal/src/plugins/Setup/GitConfig/OverwriteAllConfirmDialog.tsx`, `OverwriteAllNotebooksDialog.tsx` | Warning dialogs for "Synchronize all ... from remote". |
| `plugins/ui/package.json` | Registers the Setup entry (`"route": "git-config"`, `pluginPath` `plugins/Setup/GitConfig/module`). |
| `plugins/ui/apps/portal/src/constant.ts` | UI copy of `ConfigTypes` (`DATAFLOW_GIT_CONFIG`, `NOTEBOOK_GIT_CONFIG`). |
| `plugins/functions/portal/src/config/config.controller.ts` | Routes under `system-portal/config`. `GET :type` gives a redacted value. `GET secret/:type` gives the real value. `PUT` saves. |
| `plugins/functions/portal/src/config/config.service.ts` | `getRedactedConfigValuesByTypes` replaces `pat` with `***REDACTED***`. `insertOrUpdateConfigs` keeps the old token if the form sends that text back. |
| `plugins/functions/portal/src/common/const.ts` | `ConfigTypes`, `PAT_SECRET_CONFIG_TYPES`, `REDACTED_TEXT`. |
| `plugins/functions/portal-init/src/db/migrations/1718982722183-create-config-table.ts` | Creates `portal.config` (`type` is the primary key, `value` is a JSON string). |
| `plugins/functions/_shared/git/Git.ts`, `types.ts` | Git wrapper class `Git`: `readFile`, `listFiles`, `saveFile`, `deleteFile`, `ensureLatest`. |

### A. Dataflow git mirror

Used for: every save, duplicate or delete of a Data Transformation flow is pushed to `flows/<canvasId>.json`. The flow editor can also check and pull the repo version.

| Path | What it does |
|---|---|
| `plugins/functions/jobplugins/src/services/DataTransformationService.ts` | `getMainGit` reads the config. `saveToGitRepo`, `deleteFromGitRepo` push. `overwriteAllCanvasesFromRemote` and the single-flow overwrite pull. |
| `plugins/functions/jobplugins/src/api/PortalServerAPI.ts` | `getConfigSecretByType` calls `system-portal/config/secret/dataflow-git-config` with the user's token. |
| `plugins/functions/jobplugins/src/controllers/DataTransformationController.ts` | Routes `/:id/remote-diff-check`, `/:id/overwrite-from-remote`, `/overwrite-all-from-remote`. |
| `plugins/functions/jobplugins/src/const.ts` | `GIT_REPO_CONSTANTS` (sub folders `flows` and `fhir`). |
| `plugins/ui/apps/portal/src/hooks/useOverwriteAllCanvasesFromRemote.ts`, `plugins/ui/apps/flow/src/features/flow/slices/dataflow-slice.ts` | UI callers. |

### B. Portal notebook git mirror (older portal notebooks)

Used for: create, update and delete of a portal notebook is pushed to `notebooks/<notebookId>.json`.

| Path | What it does |
|---|---|
| `plugins/functions/portal/src/notebook/notebook.service.ts` | `getMainGit` reads `notebook-git-config` directly through `ConfigService` (same function, no HTTP call). |
| `plugins/functions/portal/src/notebook/notebook.controller.ts` | Routes under `system-portal/notebook`, including the same three remote routes as A. |
| `plugins/ui/apps/notebook-ui/src/api/study-notebook.ts`, `plugins/ui/apps/portal/src/axios/study-notebook.ts` | UI callers. |

### C. Notebook mirror for the newer notebook plugin

Used for: the same mirror idea for notebooks stored by the notebook plugin in `plugins/atlas/trex-notebook` (a git submodule). This is a separate plugin, `@ohdsi/notebook-git`.
**The push part is switched off today**: `GIT_MIRROR_ENABLED = false` in the client. Only `GET /templates` is in real use.

| Path | What it does |
|---|---|
| `plugins/notebook_git/package.json` | Declares function `notebook-git-api`, its env (`NOTEBOOK_GIT_PAT`, `NOTEBOOK_TEMPLATE_REPO_URL`, `NOTEBOOK_TEMPLATE_REPO_BRANCH`) and route scopes under `/plugins/ohdsi/notebook-git-api`. |
| `plugins/notebook_git/notebook-git-api/config.ts` | `loadGitConfig`: URL and branch from `notebook.app_settings`, token from env only. It ignores any `pat` in the row on purpose. |
| `plugins/notebook_git/notebook-git-api/router.ts`, `index.ts` | Routes: `/:id/mirror`, `/:id/remote-diff-check`, `/:id/overwrite-from-remote`, `/overwrite-all-from-remote`, `/templates`. |
| `plugins/notebook_git/notebook-git-api/git.ts` | Trimmed copy of `_shared/git/Git.ts`. |
| `plugins/notebook_git/notebook-git-api/templates.ts` | `loadTemplateConfig`: template repo from env. |
| `plugins/atlas/trex-notebook/plugins/notebook-plugin/src/api/notebookGit.ts` | Client. Holds the `GIT_MIRROR_ENABLED` flag. |
| `plugins/atlas/trex-notebook/plugins/metadata-api/migrations/V3__app_settings.sql` | Creates `notebook.app_settings` (key, value). This file is in the submodule only. The migrations that D2E mounts (`services/trex/migrations/notebook/migrations/`) do not have it. |

### D. Template repos (env only, read-only)

The env values are declared per function in `plugins/functions/package.json`, with public default repos.

| Env variables | Read by | Used for |
|---|---|---|
| `DATAFLOW_TEMPLATE_REPO_URL`, `DATAFLOW_TEMPLATE_BRANCH` | `DataTransformationService.getTemplateGit` | Flow templates (`flows/` folder) |
| `FHIR_STRUCTURE_MAP_TEMPLATE_REPO_URL`, `..._REPO_BRANCH` | `DataTransformationService.getFhirTemplateGit` | FHIR structure map templates (`fhir/` folder) |
| `NOTEBOOK_TEMPLATE_REPO_URL`, `NOTEBOOK_TEMPLATE_REPO_BRANCH` | `NotebookService.getTemplateGit` (portal) and `loadTemplateConfig` (notebook_git) | Notebook templates (`notebooks/` folder) |
| `GIT_DASHBOARDS_REPO_URL`, `..._REPO_BRANCH` | `plugins/functions/portal/src/git-dashboards/git-dashboard.service.ts` | Dashboard template `.R` files. See `04-dashboards.md`. |
| `GIT_STUDIES_REPO_URL`, `..._REPO_BRANCH` | `plugins/functions/portal/src/git-studies/git-studies.service.ts` | `studies.json` and Strategus JSON. See `07-studies-sibyl-and-strategus-flow.md`. |
| `GIT_RESULT_VIEWER_TEMPLATE_REPO_URL`, `..._REPO_BRANCH` | `plugins/functions/strategus-analysis/src/templates/services.ts` | Result viewer template `.R` files |

## 5. Where the data is stored

- `portal.config`: rows `dataflow-git-config` and `notebook-git-config`. Value is JSON `{repoUrl, pat, branch}`. The token is stored as plain text in this JSON.
- `notebook.app_settings`: row `notebook-git-config` with `{repoUrl, branch}`, for feature C. No D2E code writes this row today.
- Env of the function: `NOTEBOOK_GIT_PAT` and all template repo variables.
- Local clones on the function's disk, one folder per repo URL and branch: `./DataTransformation`, `./DataTransformationTemplates`, `./NotebookRepository`, `./NotebookTemplateRepository`, `./NotebookGitRepository`, `./StudiesRepository`, `./StudiesDashboardRepository`, `./ResultViewerTemplateRepository`. Each has a sub folder named with a 12 character hash (see the `Git` constructor).

## 6. Run and debug locally

- Logs: `npm run logs` (script in the root `package.json`). Search for `Git config not set, skip git operations` (A), `Git remote URL or default branch not configured` (B), `Cloning repository from`.
- Read the saved config without the token: `GET /system-portal/config/dataflow-git-config`.
- Feature C has unit tests next to the code: `plugins/notebook_git/notebook-git-api/*.test.ts`. `_shared/git/Git.ts` has no tests.
- Local mount for feature C: `./plugins/notebook_git:/usr/src/plugins/notebook-git` in `docker-compose-local.yml`.
- A git failure in A or B happens after the database write. So the row is saved even when the push fails.

## 7. Traps for new developers

- **Same key, two stores.** `notebook-git-config` exists in `portal.config` (B) and in `notebook.app_settings` (C). Saving on the Setup page does not configure C. Proof: `plugins/notebook_git/notebook-git-api/config.ts`.
- **C does nothing today.** No UI writes the `notebook.app_settings` row, and the D2E notebook migrations do not create that table (whether it exists in a running stack is not confirmed). In both cases `loadGitConfig` returns null and the route answers `skipped`. The client also has `GIT_MIRROR_ENABLED = false`. Proof: `notebookGit.ts`, `router.ts` (`doMirror`).
- **`NOTEBOOK_GIT_PAT` is not in any compose file.** It is only named in `plugins/notebook_git/package.json`. You must set it in the environment yourself.
- **Env name mismatch.** `plugins/functions/portal/src/env.ts` reads `NOTEBOOK_TEMPLATE_BRANCH`, but `plugins/functions/package.json` and `docker-compose.yml` set `NOTEBOOK_TEMPLATE_REPO_BRANCH`. So the portal notebook template branch is not set from config. The effect on the clone is not confirmed.
- **Two defaults for one variable.** `FHIR_STRUCTURE_MAP_TEMPLATE_REPO_BRANCH` defaults to `main` in `docker-compose.yml` and to another branch in `plugins/functions/package.json`.
- **Save writes both blocks.** `handleSave` in `GitConfig.tsx` always sends both config types, also when you changed only one.
- **The sync button needs a token in the form.** `isDataflowConfigValid` requires `pat`, but the backend only requires `repoUrl` and `branch`.
- **Two wrappers.** A fix in `_shared/git/Git.ts` is not in `plugins/notebook_git/notebook-git-api/git.ts`, and the other way round.
- **Config types are listed three times**: `plugins/functions/portal/src/common/const.ts`, `plugins/functions/portal-init/src/common/const.ts`, `plugins/ui/apps/portal/src/constant.ts`.
- `GITHUB_TOKEN`, `GITHUB_PAT` and `GH_TOKEN` in the compose files are for builds and package downloads. They are not part of this feature.

## 8. Good first tasks

These are suggestions, not existing tickets.

1. Fix the `NOTEBOOK_TEMPLATE_BRANCH` / `NOTEBOOK_TEMPLATE_REPO_BRANCH` name mismatch in `plugins/functions/portal/src/env.ts`.
2. Add unit tests for `plugins/functions/_shared/git/Git.ts` (file name checks, `subDir`). Use `plugins/notebook_git/notebook-git-api/git.test.ts` as a model.
3. Add a setup screen (or extend the Setup page) that writes `notebook-git-config` to `notebook.app_settings`, then switch on `GIT_MIRROR_ENABLED`.
4. Make `GitConfig.tsx` save only the block that changed.
5. Write one short README that lists all git env variables and their readers (part D of this doc is a start).
