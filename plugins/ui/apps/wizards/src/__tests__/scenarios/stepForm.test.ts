/**
 * Runs the StepForm scenarios against the Vue StepForm (#3678).
 */
import { flushPromises, mount } from "@vue/test-utils";
import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { createPinia, setActivePinia } from "pinia";
import { createVuetify } from "vuetify";
import { expect, vi } from "vitest";
import StepForm from "../../components/StepForm.vue";
import { usePortalPropsStore } from "../../stores/portalProps";
import { useWizardStore } from "../../stores/wizard";
import type { PortalProps } from "../../types/portal";
import { defineStepFormScenarios } from "./stepForm.scenarios";
import { scenarioMocks } from "./stepForm.mocks";
import type { StepFormAdapter } from "./stepFormHarness";

vi.mock("../../config/wizardDefinitions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/wizardDefinitions")>()),
  getWizardById: (...args: unknown[]) => (scenarioMocks.getWizardById as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../config/cdwConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/cdwConfig")>()),
  fetchCdwConfig: (...args: unknown[]) => (scenarioMocks.fetchCdwConfig as (...a: unknown[]) => unknown)(...args),
  fetchAttributeValues: (...args: unknown[]) =>
    (scenarioMocks.fetchAttributeValues as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../api/atlasSourceApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/atlasSourceApi")>()),
  listAtlasSources: (...args: unknown[]) => (scenarioMocks.listAtlasSources as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../services/wizardDashboardFlow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/wizardDashboardFlow")>()),
  runWizardDashboardFlow: (...args: unknown[]) =>
    (scenarioMocks.runWizardDashboardFlow as (...a: unknown[]) => unknown)(...args),
}));

// Keeps the bookmark cache off the network; it is not part of the form.
vi.mock("../../api/wizardCohortApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/wizardCohortApi")>()),
  listPatientAnalyticsCohorts: async () => [],
}));

const vueAdapter: StepFormAdapter = {
  name: "Vue",
  async mount(options) {
    const pinia = createPinia();
    setActivePinia(pinia);
    usePortalPropsStore().applyProps((options.portalProps ?? {}) as PortalProps);
    const store = useWizardStore();
    // StepForm reads formData as its starting values, so set up first,
    // as WizardShell only shows it once a wizard is selected.
    if (options.wizard) {
      scenarioMocks.getWizardById.mockResolvedValue(options.wizard);
      await store.selectWizard(options.wizard.id);
      if (options.formData) store.updateFormData(options.formData);
    }
    const wrapper = mount(StepForm, { global: { plugins: [pinia, createVuetify()] }, attachTo: document.body });
    await flushPromises();
    return {
      container: wrapper.element.parentElement as HTMLElement,
      state: () => ({
        currentStepIndex: store.currentStepIndex,
        selectedWizardId: store.selectedWizardId,
        formData: store.formData,
      }),
      unmount: () => {
        wrapper.unmount();
        document.body.innerHTML = "";
      },
    };
  },
  driver: {
    // The year pickers are D2eSelects (project#131): open the menu, click the year.
    async chooseYear(harness, fieldId, part, year) {
      const input = harness.container.querySelector<HTMLInputElement>(`#${fieldId}_${part}`)!;
      await userEvent.click(input);
      const lists = await screen.findAllByRole("listbox");
      await userEvent.click(within(lists[lists.length - 1]).getByRole("option", { name: year }));
      await waitFor(() => expect(screen.queryAllByRole("listbox")).toHaveLength(0));
    },
    yearControl(harness, fieldId, part) {
      return harness.container.querySelector<HTMLElement>(`#${fieldId}_${part}`)!;
    },
  },
};

defineStepFormScenarios(vueAdapter);
