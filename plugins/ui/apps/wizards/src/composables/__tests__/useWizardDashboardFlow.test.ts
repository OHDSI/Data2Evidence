import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { useWizardDashboardFlow, type OpenWizardDashboardInput } from "../useWizardDashboardFlow";
import type { WizardDashboardFlowDependencies, PendingWizardBookmark } from "../../services/wizardDashboardFlow";
import type { WizardDashboardResult, WizardDashboardState } from "../../services/wizardDashboardState";
import { wizardMocks } from "../../__tests__/support/wizardMocks";

vi.mock("../../services/wizardDashboardFlow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/wizardDashboardFlow")>()),
  runWizardDashboardFlow: (...args: unknown[]) =>
    (wizardMocks.runWizardDashboardFlow as (...a: unknown[]) => unknown)(...args),
}));

interface DashboardFlowMountOptions {
  datasetId?: string;
  username?: string;
  ensureCache: () => Promise<unknown>;
  refreshCache: () => Promise<unknown>;
}

interface DashboardFlowHarness {
  state(): WizardDashboardState;
  openDashboard(loadInput: () => Promise<OpenWizardDashboardInput>): void;
  retry(): void;
  close(): void;
  setDatasetId(datasetId: string | undefined): Promise<void>;
  settle(): Promise<void>;
  unmount(): void;
}

function mountFlow(options: DashboardFlowMountOptions): DashboardFlowHarness {
  const datasetId = ref(options.datasetId);
  let flow!: ReturnType<typeof useWizardDashboardFlow>;
  const host = mount(
    defineComponent({
      setup() {
        flow = useWizardDashboardFlow({
          datasetId: () => datasetId.value,
          username: options.username,
          ensureCache: options.ensureCache,
          refreshCache: options.refreshCache,
        });
        return () => h("div");
      },
    }),
  );
  return {
    state: () => flow.state.value,
    openDashboard: (load) => flow.openDashboard(load),
    retry: () => flow.retry(),
    close: () => flow.close(),
    async setDatasetId(next) {
      datasetId.value = next;
      await flushPromises();
    },
    settle: () => flushPromises(),
    unmount: () => host.unmount(),
  };
}

const META_WITH_CDM = {
  configId: "pa-1",
  configVersion: "1",
  dependentConfig: { configId: "cdm-1", configVersion: "7" },
};

const loadInput = (overrides: Partial<OpenWizardDashboardInput> = {}) =>
  vi.fn(async (): Promise<OpenWizardDashboardInput> => ({
    bookmark: { filter: {} } as OpenWizardDashboardInput["bookmark"],
    wizardConfig: { dashboardType: "calculate-incidence" },
    configMeta: META_WITH_CDM as OpenWizardDashboardInput["configMeta"],
    ...overrides,
  }));

const RESULT: WizardDashboardResult = {
  bookmarkId: "b-1",
  bookmarkName: "Wizard 1",
  cohortId: 42,
  wizardConfig: { dashboardType: "calculate-incidence" },
  mriquery: "q",
  cacheOutcome: "miss",
};

interface FlowCall {
  input: Record<string, unknown> & { signal: AbortSignal; pendingBookmark?: PendingWizardBookmark };
  deps: WizardDashboardFlowDependencies;
  resolve(result: WizardDashboardResult): void;
  reject(error: unknown): void;
}

describe("useWizardDashboardFlow", () => {
  let harness: DashboardFlowHarness | undefined;
  let calls: FlowCall[];
  const ensureCache = vi.fn(async () => []);
  const refreshCache = vi.fn(async () => []);

  const mount = (options: Partial<DashboardFlowMountOptions> = {}) => {
    harness = mountFlow({ datasetId: "ds-1", username: "admin", ensureCache, refreshCache, ...options });
    return harness;
  };

  beforeEach(() => {
    calls = [];
    wizardMocks.runWizardDashboardFlow
      .mockReset()
      .mockImplementation(
        (input: FlowCall["input"], deps: FlowCall["deps"]) =>
          new Promise<WizardDashboardResult>((resolve, reject) => calls.push({ input, deps, resolve, reject })),
      );
  });

  afterEach(() => {
    harness?.unmount();
    harness = undefined;
  });

  it("starts closed and idle", () => {
    expect(mount().state()).toMatchObject({ isOpen: false, status: "idle", result: null, error: null });
  });

  it("opens straight away, then runs the flow with the dataset, user and config ids", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    expect(h.state()).toMatchObject({ isOpen: true, status: "applying-filters", datasetId: "ds-1" });
    await h.settle();
    expect(calls).toHaveLength(1);
    expect(calls[0].input).toMatchObject({
      datasetId: "ds-1",
      username: "admin",
      paConfigId: "pa-1",
      cdmConfigId: "cdm-1",
      cdmConfigVersion: "7",
      wizardConfig: { dashboardType: "calculate-incidence" },
    });
    expect(calls[0].input.signal.aborted).toBe(false);
    expect(calls[0].deps.ensureCache).toBe(ensureCache);
    expect(calls[0].deps.refreshCache).toBe(refreshCache);
  });

  it("follows the stages and the bookmark name, then shows the result", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    calls[0].deps.onStage?.("materializing");
    calls[0].deps.onBookmarkCreated?.({ bmkId: "b-1", bookmarkName: "Wizard 1" } as PendingWizardBookmark);
    await h.settle();
    expect(h.state()).toMatchObject({ status: "materializing", pendingBookmarkName: "Wizard 1" });
    calls[0].resolve(RESULT);
    await h.settle();
    expect(h.state()).toMatchObject({ isOpen: true, status: "ready", result: RESULT, error: null });
  });

  it.each([
    ["applying-filters", "We couldn't apply the filters. Please try again."],
    ["materializing", "We couldn't generate the cohort. Please try again."],
    ["opening-dashboard", "We couldn't open the dashboard. Please try again."],
  ] as const)("explains a failure during %s", async (stage, message) => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    if (stage !== "applying-filters") calls[0].deps.onStage?.(stage);
    calls[0].reject(new Error("boom"));
    await h.settle();
    expect(h.state()).toMatchObject({ status: "error", error: message, errorStage: stage });
  });

  it("says the request was cancelled when the flow reports an abort itself", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    calls[0].reject(new DOMException("stop", "AbortError"));
    await h.settle();
    expect(h.state().error).toBe("The dashboard request was cancelled.");
  });

  it("stops before the network when the dataset has no CDM configuration", async () => {
    const h = mount();
    h.openDashboard(loadInput({ configMeta: { configId: "pa-1", configVersion: "1" } as never }));
    await h.settle();
    expect(calls).toHaveLength(0);
    expect(h.state()).toMatchObject({
      status: "error",
      errorStage: "applying-filters",
      error: "The active dataset configuration is incomplete. The Cohort Builder option is still available.",
    });
  });

  it.each([
    ["no dataset", { datasetId: undefined }],
    ["no user", { username: undefined }],
  ])("stops before the network with %s", async (_name, options) => {
    const h = mount(options);
    h.openDashboard(loadInput());
    await h.settle();
    expect(calls).toHaveLength(0);
    expect(h.state().errorStage).toBe("applying-filters");
  });

  it("explains when the analysis cannot be prepared", async () => {
    const h = mount();
    h.openDashboard(vi.fn(async () => Promise.reject(new Error("config"))));
    await h.settle();
    expect(h.state()).toMatchObject({
      status: "error",
      errorStage: "opening-dashboard",
      error: "We couldn't prepare this Wizard analysis. Please try again.",
    });
  });

  it("retries a failed run with the same input and the bookmark it already created", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    const bookmark = { bmkId: "b-1", bookmarkName: "Wizard 1" } as PendingWizardBookmark;
    calls[0].deps.onBookmarkCreated?.(bookmark);
    calls[0].reject(new Error("boom"));
    await h.settle();
    h.retry();
    await h.settle();
    expect(calls).toHaveLength(2);
    expect(calls[1].input).toMatchObject({ datasetId: "ds-1", paConfigId: "pa-1", pendingBookmark: bookmark });
    expect(h.state()).toMatchObject({ status: "applying-filters", pendingBookmarkName: "Wizard 1" });
  });

  it("retries the preparation when that is what failed", async () => {
    const h = mount();
    const load = vi.fn().mockRejectedValueOnce(new Error("config")).mockImplementation(loadInput());
    h.openDashboard(load);
    await h.settle();
    h.retry();
    await h.settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(1);
  });

  it("closing aborts the run; a late result keeps it closed, and reopening starts fresh", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    h.close();
    expect(calls[0].input.signal.aborted).toBe(true);
    expect(h.state().isOpen).toBe(false);
    calls[0].resolve(RESULT);
    await h.settle();
    expect(h.state().isOpen).toBe(false);
    h.openDashboard(loadInput());
    expect(h.state()).toMatchObject({ isOpen: true, status: "applying-filters", result: null });
  });

  it("a new run aborts the previous one, whose late result is ignored", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    h.openDashboard(loadInput());
    await h.settle();
    expect(calls[0].input.signal.aborted).toBe(true);
    calls[0].resolve(RESULT);
    await h.settle();
    expect(h.state().status).toBe("applying-filters");
  });

  it("changing the dataset aborts the run, resets, and forgets what to retry", async () => {
    const h = mount();
    const load = loadInput();
    h.openDashboard(load);
    await h.settle();
    await h.setDatasetId("ds-2");
    expect(calls[0].input.signal.aborted).toBe(true);
    expect(h.state()).toMatchObject({ isOpen: false, status: "idle", datasetId: null });
    h.retry();
    await h.settle();
    expect(calls).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("aborts a running flow when unmounted", async () => {
    const h = mount();
    h.openDashboard(loadInput());
    await h.settle();
    const signal = calls[0].input.signal;
    h.unmount();
    harness = undefined;
    expect(signal.aborted).toBe(true);
  });
});
