/**
 * Dashboard flow for the wizard form: runs runWizardDashboardFlow and keeps
 * its state for WizardDashboardModal. The behaviour is pinned by
 * src/__parity__/dashboardFlow.scenarios.ts (recorded from the React version,
 * #3678).
 */
import { onScopeDispose, readonly, shallowRef, toValue, watch, type MaybeRefOrGetter } from "vue";
import type { ConfigMeta } from "../config/cdwConfig";
import type { MriBookmark } from "../utils/mriQuery";
import {
  runWizardDashboardFlow,
  type PendingWizardBookmark,
  type RunWizardDashboardFlowInput,
} from "../services/wizardDashboardFlow";
import {
  initialWizardDashboardState,
  wizardDashboardReducer,
  type WizardDashboardEvent,
  type WizardDashboardState,
} from "../services/wizardDashboardState";

interface UseWizardDashboardFlowOptions {
  datasetId: MaybeRefOrGetter<string | undefined>;
  username: MaybeRefOrGetter<string | undefined>;
  ensureCache: () => Promise<unknown>;
  refreshCache: () => Promise<unknown>;
}

export interface OpenWizardDashboardInput {
  bookmark: MriBookmark;
  wizardConfig: Record<string, unknown>;
  configMeta: ConfigMeta;
}

type ActiveStage = Exclude<WizardDashboardState["status"], "idle" | "ready" | "error">;

const stageErrorMessages: Record<ActiveStage, string> = {
  "applying-filters": "We couldn't apply the filters. Please try again.",
  materializing: "We couldn't generate the cohort. Please try again.",
  "opening-dashboard": "We couldn't open the dashboard. Please try again.",
};

function safeFlowError(error: unknown, stage: ActiveStage): string {
  if (error instanceof DOMException && error.name === "AbortError") return "The dashboard request was cancelled.";
  return stageErrorMessages[stage];
}

export function useWizardDashboardFlow({
  datasetId,
  username,
  ensureCache,
  refreshCache,
}: UseWizardDashboardFlowOptions) {
  const state = shallowRef<WizardDashboardState>(initialWizardDashboardState);
  const dispatch = (event: WizardDashboardEvent) => {
    state.value = wizardDashboardReducer(state.value, event);
  };

  let operationId = 0;
  let abortController: AbortController | null = null;
  let lastInput: RunWizardDashboardFlowInput | null = null;
  let pendingBookmark: PendingWizardBookmark | null = null;
  let activeStage: ActiveStage = "applying-filters";
  let lastLoadInput: (() => Promise<OpenWizardDashboardInput>) | null = null;

  function startOperation(): { id: number; controller: AbortController } {
    const id = ++operationId;
    abortController?.abort();
    abortController = new AbortController();
    return { id, controller: abortController };
  }

  function execute(input: RunWizardDashboardFlowInput) {
    const { id, controller } = startOperation();
    const flowInput = { ...input, signal: controller.signal };
    lastInput = flowInput;
    activeStage = "applying-filters";
    dispatch({
      type: "start",
      operationId: id,
      datasetId: input.datasetId,
      pendingBookmarkName: input.pendingBookmark?.bookmarkName,
    });

    void runWizardDashboardFlow(flowInput, {
      ensureCache,
      refreshCache,
      onStage: (status) => {
        activeStage = status;
        dispatch({ type: "stage", operationId: id, status });
      },
      onBookmarkCreated: (bookmark) => {
        pendingBookmark = bookmark;
        if (lastInput) lastInput.pendingBookmark = bookmark;
        dispatch({ type: "bookmark-name", operationId: id, bookmarkName: bookmark.bookmarkName });
      },
    })
      .then((result) => {
        dispatch({ type: "ready", operationId: id, result });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          dispatch({ type: "fail", operationId: id, message: safeFlowError(error, activeStage), stage: activeStage });
        }
      });
  }

  function openDashboard(loadInput: () => Promise<OpenWizardDashboardInput>) {
    // Use the dataset and user from when Open was clicked.
    const currentDatasetId = toValue(datasetId);
    const currentUsername = toValue(username);
    lastLoadInput = loadInput;
    pendingBookmark = null;
    const { id, controller } = startOperation();
    dispatch({ type: "start", operationId: id, datasetId: currentDatasetId ?? "" });

    void loadInput()
      .then(({ bookmark, wizardConfig, configMeta }) => {
        if (controller.signal.aborted) return;
        if (!currentDatasetId || !currentUsername || !configMeta.dependentConfig) {
          dispatch({
            type: "fail",
            operationId: id,
            message: "The active dataset configuration is incomplete. The Cohort Builder option is still available.",
            stage: "applying-filters",
          });
          return;
        }
        execute({
          datasetId: currentDatasetId,
          username: currentUsername,
          paConfigId: configMeta.configId,
          cdmConfigId: configMeta.dependentConfig.configId,
          cdmConfigVersion: configMeta.dependentConfig.configVersion,
          bookmark,
          wizardConfig,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          dispatch({
            type: "fail",
            operationId: id,
            message: "We couldn't prepare this Wizard analysis. Please try again.",
            stage: "opening-dashboard",
          });
        }
      });
  }

  function retry() {
    if (!lastInput) {
      if (lastLoadInput) openDashboard(lastLoadInput);
      return;
    }
    execute({ ...lastInput, pendingBookmark: pendingBookmark ?? lastInput.pendingBookmark });
  }

  function close() {
    abortController?.abort();
    dispatch({ type: "close" });
  }

  // Runs at setup too, so every mount starts from a clean state.
  watch(
    () => toValue(datasetId),
    (currentDatasetId) => {
      abortController?.abort();
      lastInput = null;
      pendingBookmark = null;
      lastLoadInput = null;
      dispatch({ type: "dataset-changed", datasetId: currentDatasetId });
    },
    { immediate: true },
  );

  onScopeDispose(() => abortController?.abort());

  return { state: readonly(state), openDashboard, retry, close };
}
