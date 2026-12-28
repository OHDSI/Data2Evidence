import {
  initialWizardDashboardState,
  type WizardDashboardResult,
  type WizardDashboardState,
} from "../../services/wizardDashboardState";

export interface ModalProps {
  state: WizardDashboardState;
  onClose: () => void;
  onRetry: () => void;
  datasetId?: string;
  getToken?: () => Promise<string>;
}

export interface IframeProps {
  datasetId: string;
  cohortId: number;
  wizardConfig: Record<string, unknown>;
  mriquery: string;
  getToken?: () => Promise<string>;
}

export const DASHBOARD_RESULT: WizardDashboardResult = {
  bookmarkId: "b-1",
  bookmarkName: "Wizard 1",
  cohortId: 42,
  wizardConfig: { dashboardType: "incidence", minAge: 60 },
  mriquery: "mri-q",
  cacheOutcome: "miss",
};

export const stateWith = (patch: Partial<WizardDashboardState>): WizardDashboardState => ({
  ...initialWizardDashboardState,
  isOpen: true,
  operationId: 1,
  datasetId: "ds-1",
  ...patch,
});

export const shinyMessage = (
  iframe: HTMLIFrameElement,
  data: unknown,
  options: { origin?: string; source?: Window | null } = {},
) =>
  new MessageEvent("message", {
    data,
    origin: options.origin ?? window.location.origin,
    source: options.source === undefined ? iframe.contentWindow : options.source,
  });
