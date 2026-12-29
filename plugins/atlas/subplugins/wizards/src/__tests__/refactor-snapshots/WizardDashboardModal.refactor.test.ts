import { screen, waitFor, within } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShinyDashboardIframe from "../../components/ShinyDashboardIframe.vue";
import WizardDashboardModal from "../../components/WizardDashboardModal.vue";
import { DASHBOARD_RESULT, shinyMessage, stateWith, type ModalProps } from "../support/dashboardFixtures";
import { mountComponent, type MountedComponent } from "../support/mountComponent";
import { markup } from "./markup";

describe("WizardDashboardModal refactor snapshots", () => {
  let mounted: MountedComponent<object> | undefined;

  const mountModal = (state: ModalProps["state"]) => {
    const props: ModalProps = {
      state,
      onClose: vi.fn(),
      onRetry: vi.fn(),
      datasetId: "ds-1",
      getToken: vi.fn(async () => "token-1"),
    };
    mounted = mountComponent(WizardDashboardModal, props) as MountedComponent<object>;
    return mounted;
  };

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    vi.restoreAllMocks();
  });

  it.each(["applying-filters", "materializing", "opening-dashboard"] as const)(
    "renders the busy dialog while %s",
    async (status) => {
      const component = mountModal(stateWith({ status }));
      await expect(markup(component.container)).toMatchFileSnapshot(`./__snapshots__/dashboardModal.${status}.html`);
    },
  );

  it("renders the error dialog", async () => {
    const component = mountModal(
      stateWith({ status: "error", error: "We couldn't generate the cohort. Please try again." }),
    );
    const dialog = screen.getByRole("dialog", { name: "Wizard dashboard" });
    await waitFor(() =>
      expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close dashboard" })),
    );
    await expect(markup(component.container)).toMatchFileSnapshot("./__snapshots__/dashboardModal.error.html");
  });

  it("renders the dashboard when ready", async () => {
    const component = mountModal(stateWith({ status: "ready", result: DASHBOARD_RESULT }));
    await waitFor(() => expect(screen.getByText("Loading dashboard…")).toBeTruthy());
    await expect(markup(component.container)).toMatchFileSnapshot("./__snapshots__/dashboardModal.ready.html");
  });

  it("renders the dashboard frame's own error", async () => {
    const component = mountComponent(ShinyDashboardIframe, {
      datasetId: "ds-1",
      cohortId: 42,
      wizardConfig: { dashboardType: "incidence", minAge: 60 },
      mriquery: "mri-q",
      getToken: vi.fn(async () => "token-1"),
    });
    mounted = component as MountedComponent<object>;
    const iframe = screen.getByTitle("Wizard analysis dashboard") as HTMLIFrameElement;
    await component.update(() => window.dispatchEvent(shinyMessage(iframe, { type: "SHINYLIVE_ERROR" })));
    await screen.findByRole("alert");
    await expect(markup(component.container)).toMatchFileSnapshot("./__snapshots__/dashboardIframe.error.html");
  });
});
