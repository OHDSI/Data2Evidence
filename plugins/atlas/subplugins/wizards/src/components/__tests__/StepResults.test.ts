import { createPinia, setActivePinia, type Pinia } from "pinia";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import type { WizardDefinition, WizardStepConfig } from "../../types/wizard";
import { useWizardStore } from "../../stores/wizard";
import StepResults from "../StepResults.vue";

const makeWizard = (resultsStep: Partial<WizardStepConfig> = {}): WizardDefinition =>
  ({
    id: "cohort",
    name: "Cohort Characterization",
    description: "Describe a cohort",
    fields: [
      { id: "cohort", label: "Target cohort" },
      { id: "days", label: "Time window" },
    ],
    steps: [
      { id: "form", type: "form" },
      { id: "results", type: "results", ...resultsStep },
    ],
  }) as unknown as WizardDefinition;

let pinia: Pinia;

const mountResults = (formData: Record<string, unknown> = {}, resultsStep: Partial<WizardStepConfig> = {}) => {
  const store = useWizardStore();
  store.selectedWizardId = "cohort";
  store.selectedWizard = makeWizard(resultsStep);
  store.currentStepIndex = 1;
  store.updateFormData(formData);
  return { store, wrapper: mount(StepResults, { global: { plugins: [pinia] } }) };
};

const summaryRows = (wrapper: ReturnType<typeof mountResults>["wrapper"]) =>
  wrapper.findAll('[data-testid="summary-item"]').map((row) => row.text());

describe("StepResults", () => {
  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
  });

  it("shows the step title", () => {
    const { wrapper } = mountResults({}, { title: "All done" });

    expect(wrapper.get("h2").text()).toBe("All done");
  });

  it("falls back to a default title", () => {
    const { wrapper } = mountResults();

    expect(wrapper.get("h2").text()).toBe("Wizard Complete!");
  });

  it("lists each form value with its field label", () => {
    const { wrapper } = mountResults({ cohort: "Diabetes", days: "365" });

    expect(summaryRows(wrapper)).toEqual(["Target cohort:Diabetes", "Time window:365"]);
  });

  it("uses the field id as the label when no field matches", () => {
    const { wrapper } = mountResults({ unknownField: "x" });

    expect(summaryRows(wrapper)).toEqual(["unknownField:x"]);
  });

  it("shows non-text values as text", () => {
    const { wrapper } = mountResults({ days: 30, cohort: true });

    expect(summaryRows(wrapper)).toEqual(["Time window:30", "Target cohort:true"]);
  });

  it("Back goes to the previous step", async () => {
    const { store, wrapper } = mountResults();

    await wrapper.get("button").trigger("click");

    expect(store.currentStepIndex).toBe(0);
  });

  it("shows an error when no wizard is selected", () => {
    const wrapper = mount(StepResults, { global: { plugins: [pinia] } });

    expect(wrapper.get("h2").text()).toBe("Error");
    expect(wrapper.get('[role="alert"]').text()).toBe("Error: No wizard selected. Please return to wizard selection.");
    expect(wrapper.find("button").exists()).toBe(false);
  });
});
