import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import WizardDashboardModal from "../WizardDashboardModal.vue";
import { initialWizardDashboardState } from "../../services/wizardDashboardState";
import { DASHBOARD_RESULT, stateWith, type ModalProps } from "../../__tests__/support/dashboardFixtures";
import { mountComponent, type MountedComponent } from "../../__tests__/support/mountComponent";

const IFRAME_URL = "/gateway/api/dataset/shiny-live/ds-1_cohort_incidence_python/";

describe("WizardDashboardModal", () => {
  let mounted: MountedComponent<ModalProps> | undefined;
  const user = userEvent.setup();

  const mountModal = (patch: Partial<ModalProps> = {}) => {
    const props: ModalProps = {
      state: stateWith({ status: "applying-filters" }),
      onClose: vi.fn(),
      onRetry: vi.fn(),
      datasetId: "ds-1",
      getToken: vi.fn(async () => "token-1"),
      ...patch,
    };
    mounted = mountComponent(WizardDashboardModal, props);
    return { component: mounted, props };
  };

  const rendersNothing = (container: HTMLElement) => {
    expect(container.children).toHaveLength(0);
    expect(container.textContent?.trim()).toBe("");
  };

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders nothing while closed", () => {
    const { component } = mountModal({ state: initialWizardDashboardState });
    rendersNothing(component.container);
  });

  it.each([
    ["applying-filters", "Applying filters..."],
    ["materializing", "Creating the cohort…"],
    ["opening-dashboard", "Opening the dashboard…"],
  ] as const)("while %s: a busy dialog with the stage message and no way to close", async (status, message) => {
    const { props } = mountModal({ state: stateWith({ status }) });
    const dialog = screen.getByRole("dialog", { name: "Generating dashboard" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-busy")).toBe("true");
    expect(within(dialog).getByText(message)).toBeTruthy();
    expect(within(dialog).queryByRole("button")).toBeNull();
    await user.keyboard("{Escape}");
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("on error: shows the message, focuses Close, and offers Try again", async () => {
    const { props } = mountModal({
      state: stateWith({ status: "error", error: "We couldn't generate the cohort. Please try again." }),
    });
    const dialog = screen.getByRole("dialog", { name: "Wizard dashboard" });
    expect(dialog.getAttribute("aria-busy")).toBe("false");
    expect(within(dialog).getByText("We couldn't generate the cohort. Please try again.")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close dashboard" })),
    );
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it("closes with the × button or Escape once it is not working", async () => {
    const { props } = mountModal({ state: stateWith({ status: "error", error: "x" }) });
    await user.click(screen.getByRole("button", { name: "Close dashboard" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("allows Escape as soon as the run stops working", async () => {
    const { component, props } = mountModal();
    await user.keyboard("{Escape}");
    expect(props.onClose).not.toHaveBeenCalled();
    await component.setProps({ ...props, state: stateWith({ status: "error", error: "x" }) });
    await user.keyboard("{Escape}");
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("gives focus back to where it was when the dialog closes", async () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const { component, props } = mountModal({ state: stateWith({ status: "error", error: "x" }) });
    await waitFor(() => expect(document.activeElement).not.toBe(opener));
    await component.setProps({ ...props, state: stateWith({ status: "error", error: "x", isOpen: false }) });
    await waitFor(() => expect(document.activeElement).toBe(opener));
    rendersNothing(component.container);
    opener.remove();
  });

  it("when ready: shows the dashboard iframe for the result", async () => {
    mountModal({ state: stateWith({ status: "ready", result: DASHBOARD_RESULT }) });
    const dialog = screen.getByRole("dialog", { name: "Wizard dashboard" });
    const iframe = within(dialog).getByTitle("Wizard analysis dashboard") as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toBe(IFRAME_URL);
    await waitFor(() => expect(screen.getByText("Loading dashboard…")).toBeTruthy());
  });

  it("when ready without a dataset: says the context is incomplete", () => {
    mountModal({ state: stateWith({ status: "ready", result: DASHBOARD_RESULT }), datasetId: undefined });
    expect(screen.getByText("The dashboard context is incomplete.")).toBeTruthy();
    expect(screen.queryByTitle("Wizard analysis dashboard")).toBeNull();
  });
});
