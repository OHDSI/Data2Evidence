import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { markup } from "./markup";
import {
  initialWizardDashboardState,
  type WizardDashboardResult,
  type WizardDashboardState,
} from "../services/wizardDashboardState";

/**
 * Behaviour and markup of WizardDashboardModal and ShinyDashboardIframe.
 * The markup snapshots were recorded from the React components the Vue port
 * replaced (#3678), so the Vue ones keep the same elements and classes.
 */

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

export interface MountedComponent<P> {
  container: HTMLElement;
  setProps(props: P): Promise<void>;
  /** Run something that changes state outside the framework (timers, window events) and let it re-render. */
  update(change: () => void): Promise<void>;
  unmount(): void;
}

export interface DashboardModalAdapter {
  name: string;
  mountModal(props: ModalProps): MountedComponent<ModalProps>;
  mountIframe(props: IframeProps): MountedComponent<IframeProps>;
}

const RESULT: WizardDashboardResult = {
  bookmarkId: "b-1",
  bookmarkName: "Wizard 1",
  cohortId: 42,
  wizardConfig: { dashboardType: "incidence", minAge: 60 },
  mriquery: "mri-q",
  cacheOutcome: "miss",
};

const stateWith = (patch: Partial<WizardDashboardState>): WizardDashboardState => ({
  ...initialWizardDashboardState,
  isOpen: true,
  operationId: 1,
  datasetId: "ds-1",
  ...patch,
});

const IFRAME_URL = "/gateway/api/dataset/shiny-live/ds-1_cohort_incidence_python/";

export function defineDashboardModalScenarios(adapter: DashboardModalAdapter): void {
  describe(`dashboard modal parity (${adapter.name})`, () => {
    let mounted: MountedComponent<never> | undefined;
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
      const component = adapter.mountModal(props);
      mounted = component as MountedComponent<never>;
      return { component, props };
    };

    afterEach(() => {
      mounted?.unmount();
      mounted = undefined;
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("renders nothing while closed", () => {
      const { component } = mountModal({ state: initialWizardDashboardState });
      expect(markup(component.container)).toBe("");
    });

    it.each([
      ["applying-filters", "Applying filters..."],
      ["materializing", "Creating the cohort…"],
      ["opening-dashboard", "Opening the dashboard…"],
    ] as const)("while %s: a busy dialog with the stage message and no way to close", async (status, message) => {
      const { component, props } = mountModal({ state: stateWith({ status }) });
      const dialog = screen.getByRole("dialog", { name: "Generating dashboard" });
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(dialog.getAttribute("aria-busy")).toBe("true");
      expect(within(dialog).getByText(message)).toBeTruthy();
      expect(within(dialog).queryByRole("button")).toBeNull();
      await user.keyboard("{Escape}");
      expect(props.onClose).not.toHaveBeenCalled();
      await expect(markup(component.container)).toMatchFileSnapshot(`./__snapshots__/dashboardModal.${status}.html`);
    });

    it("on error: shows the message, focuses Close, and offers Try again", async () => {
      const { component, props } = mountModal({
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
      await expect(markup(component.container)).toMatchFileSnapshot("./__snapshots__/dashboardModal.error.html");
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
      expect(markup(component.container)).toBe("");
      opener.remove();
    });

    it("when ready: shows the dashboard iframe for the result", async () => {
      const { component } = mountModal({ state: stateWith({ status: "ready", result: RESULT }) });
      const dialog = screen.getByRole("dialog", { name: "Wizard dashboard" });
      const iframe = within(dialog).getByTitle("Wizard analysis dashboard") as HTMLIFrameElement;
      expect(iframe.getAttribute("src")).toBe(IFRAME_URL);
      await waitFor(() => expect(screen.getByText("Loading dashboard…")).toBeTruthy());
      await expect(markup(component.container)).toMatchFileSnapshot("./__snapshots__/dashboardModal.ready.html");
    });

    it("when ready without a dataset: says the context is incomplete", () => {
      mountModal({ state: stateWith({ status: "ready", result: RESULT }), datasetId: undefined });
      expect(screen.getByText("The dashboard context is incomplete.")).toBeTruthy();
      expect(screen.queryByTitle("Wizard analysis dashboard")).toBeNull();
    });
  });

  describe(`dashboard iframe parity (${adapter.name})`, () => {
    let mounted: MountedComponent<IframeProps> | undefined;
    const user = userEvent.setup();

    const mountIframe = (patch: Partial<IframeProps> = {}) => {
      const props: IframeProps = {
        datasetId: "ds-1",
        cohortId: 42,
        wizardConfig: { dashboardType: "incidence", minAge: 60 },
        mriquery: "mri-q",
        getToken: vi.fn(async () => "token-1"),
        ...patch,
      };
      mounted = adapter.mountIframe(props);
      return { component: mounted, props };
    };

    const iframe = () => screen.getByTitle("Wizard analysis dashboard") as HTMLIFrameElement;

    const message = (data: unknown, options: { origin?: string; source?: Window | null } = {}) =>
      new MessageEvent("message", {
        data,
        origin: options.origin ?? window.location.origin,
        source: options.source === undefined ? iframe().contentWindow : options.source,
      });

    afterEach(() => {
      mounted?.unmount();
      mounted = undefined;
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("says so when the wizard has no dashboard type", () => {
      const { component } = mountIframe({ wizardConfig: {} });
      expect(screen.getByText("This Wizard does not specify a dashboard type.")).toBeTruthy();
      expect(component.container.querySelector("iframe")).toBeNull();
    });

    it("shows Loading until the dashboard says it is ready, then sends it the token and context", async () => {
      const { component } = mountIframe();
      const target = iframe().contentWindow!;
      const post = vi.spyOn(target, "postMessage");
      expect(screen.getByText("Loading dashboard…")).toBeTruthy();
      await component.update(() => window.dispatchEvent(message({ type: "SHINYLIVE_READY" })));
      await waitFor(() => expect(screen.queryByText("Loading dashboard…")).toBeNull());
      await waitFor(() => expect(post).toHaveBeenCalled());
      const [sent, origin] = post.mock.calls[post.mock.calls.length - 1];
      expect(origin).toBe(window.location.origin);
      expect(sent).toMatchObject({
        type: "AUTH_TOKEN",
        token: "token-1",
        context: {
          datasetId: "ds-1",
          cohortId: "42",
          wizardConfig: { dashboardType: "incidence", minAge: 60 },
          mriquery: "mri-q",
        },
      });
    });

    it("waits for the token before sending, if the dashboard is ready first", async () => {
      let giveToken!: (token: string) => void;
      const { component } = mountIframe({ getToken: () => new Promise((resolve) => (giveToken = resolve)) });
      const post = vi.spyOn(iframe().contentWindow!, "postMessage");
      await component.update(() => window.dispatchEvent(message({ type: "SHINYLIVE_READY" })));
      expect(post).not.toHaveBeenCalled();
      await component.update(() => giveToken("late-token"));
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][0]).toMatchObject({ token: "late-token" });
    });

    it.each([
      ["another origin", { origin: "https://evil.example" }],
      ["another window", { source: window }],
    ])("ignores messages from %s", async (_name, options) => {
      const { component } = mountIframe();
      const post = vi.spyOn(iframe().contentWindow!, "postMessage");
      await component.update(() => window.dispatchEvent(message({ type: "SHINYLIVE_READY" }, options)));
      await component.update(() => window.dispatchEvent(message({ type: "SHINYLIVE_ERROR" }, options)));
      expect(screen.getByText("Loading dashboard…")).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(post).not.toHaveBeenCalled();
    });

    it("shows the dashboard's own error and reloads it on Retry", async () => {
      const { component, props } = mountIframe();
      const first = iframe();
      await component.update(() => window.dispatchEvent(message({ type: "SHINYLIVE_ERROR" })));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("The dashboard reported an error. Please try opening it again.");
      await expect(markup(component.container)).toMatchFileSnapshot("./__snapshots__/dashboardIframe.error.html");
      await user.click(within(alert).getByRole("button", { name: "Retry dashboard" }));
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      expect(screen.getByText("Loading dashboard…")).toBeTruthy();
      expect(iframe()).not.toBe(first);
      await waitFor(() => expect(props.getToken).toHaveBeenCalledTimes(2));
    });

    it.each([
      ["no token function", { getToken: undefined }, "Authentication is unavailable for this dashboard."],
      ["an empty token", { getToken: async () => "" }, "Authentication is unavailable for this dashboard."],
      [
        "a token error",
        { getToken: async () => Promise.reject(new Error("401")) },
        "Authentication failed. Please try opening the dashboard again.",
      ],
    ])("explains %s", async (_name, patch, text) => {
      mountIframe(patch);
      expect((await screen.findByRole("alert")).textContent).toContain(text);
    });

    it("stops showing Loading 5 seconds after the page loads, even without a ready message", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { component } = mountIframe();
      await component.update(() => iframe().dispatchEvent(new Event("load")));
      await component.update(() => vi.advanceTimersByTime(4999));
      expect(screen.queryByText("Loading dashboard…")).toBeTruthy();
      await component.update(() => vi.advanceTimersByTime(1));
      expect(screen.queryByText("Loading dashboard…")).toBeNull();
    });

    it("removes its message listener when removed", () => {
      const added = vi.spyOn(window, "addEventListener");
      const removed = vi.spyOn(window, "removeEventListener");
      const { component } = mountIframe();
      const listeners = added.mock.calls.filter(([type]) => type === "message").map(([, listener]) => listener);
      expect(listeners.length).toBeGreaterThan(0);
      component.unmount();
      mounted = undefined;
      const gone = removed.mock.calls.filter(([type]) => type === "message").map(([, listener]) => listener);
      expect(gone).toEqual(expect.arrayContaining(listeners));
    });
  });
}
