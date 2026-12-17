import type { PortalProps } from "../../types/portal";
import type { WizardDefinition } from "../../types/wizard";

/**
 * Contract between the shared StepForm scenarios and a framework adapter.
 *
 * The scenarios only see the DOM. Each adapter (React until #3678, Vue now)
 * mounts its StepForm with the given state and exposes the wizard state the
 * scenarios need to check navigation.
 */
export interface StepFormMountOptions {
  wizard: WizardDefinition | null;
  formData?: Record<string, unknown>;
  portalProps?: Partial<PortalProps>;
}

export interface WizardStateSnapshot {
  currentStepIndex: number;
  selectedWizardId: string | null;
  formData: Record<string, unknown>;
}

export interface StepFormHarness {
  container: HTMLElement;
  state(): WizardStateSnapshot;
  unmount(): void;
}

/**
 * Interactions whose DOM legitimately differs between the two versions.
 * Keep this list short: every entry is a place where the UI is allowed to
 * look different, so each one must also be listed in VUE_PORT_PLAN.md §6.
 */
export interface StepFormDriver {
  /** Pick a year in a year-range field. `part` is the "from" or "to" control. */
  chooseYear(harness: StepFormHarness, fieldId: string, part: "from" | "to", year: string): Promise<void>;
  /** The element that carries aria-invalid for one side of a year range. */
  yearControl(harness: StepFormHarness, fieldId: string, part: "from" | "to"): HTMLElement;
}

export interface StepFormAdapter {
  name: string;
  mount(options: StepFormMountOptions): Promise<StepFormHarness>;
  driver: StepFormDriver;
}
