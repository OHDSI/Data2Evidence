import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShinyDashboardIframe from "../ShinyDashboardIframe.vue";
import { shinyMessage, type IframeProps } from "../../__tests__/support/dashboardFixtures";
import { mountComponent, type MountedComponent } from "../../__tests__/support/mountComponent";

describe("ShinyDashboardIframe", () => {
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
    mounted = mountComponent(ShinyDashboardIframe, props);
    return { component: mounted, props };
  };

  const iframe = () => screen.getByTitle("Wizard analysis dashboard") as HTMLIFrameElement;
  const message = (data: unknown, options?: { origin?: string; source?: Window | null }) =>
    shinyMessage(iframe(), data, options);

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
