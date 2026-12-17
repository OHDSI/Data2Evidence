/**
 * Runs the dashboard flow scenarios against the Vue composable (#3678).
 */
import { defineComponent, h, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { vi } from "vitest";
import { useWizardDashboardFlow } from "../../composables/useWizardDashboardFlow";
import { defineDashboardFlowScenarios, type DashboardFlowMountOptions } from "./dashboardFlow.scenarios";
import { scenarioMocks } from "./stepForm.mocks";

vi.mock("../../services/wizardDashboardFlow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/wizardDashboardFlow")>()),
  runWizardDashboardFlow: (...args: unknown[]) =>
    (scenarioMocks.runWizardDashboardFlow as (...a: unknown[]) => unknown)(...args),
}));

defineDashboardFlowScenarios({
  name: "Vue",
  mount(options: DashboardFlowMountOptions) {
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
  },
});
