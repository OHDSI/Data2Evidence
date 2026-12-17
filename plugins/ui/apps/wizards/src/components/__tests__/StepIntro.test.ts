import { createPinia, setActivePinia, type Pinia } from "pinia";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import type { WizardDefinition, WizardStepConfig } from "../../types/wizard";
import { useWizardStore } from "../../stores/wizard";
import StepIntro from "../StepIntro.vue";

const makeWizard = (steps: Partial<WizardStepConfig>[]): WizardDefinition =>
  ({
    id: "cohort",
    name: "Cohort Characterization",
    description: "Describe a cohort",
    fields: [{ label: "Target cohort" }, { label: "Time window" }],
    steps: steps.map((step, i) => ({ id: `step-${i}`, type: "intro", ...step })),
  }) as unknown as WizardDefinition;

let pinia: Pinia;

const mountIntro = (steps: Partial<WizardStepConfig>[] = [{}, { type: "form" }]) => {
  const store = useWizardStore();
  store.selectedWizardId = "cohort";
  store.selectedWizard = makeWizard(steps);
  store.currentStepIndex = 0;
  return { store, wrapper: mount(StepIntro, { global: { plugins: [pinia] } }) };
};

const listItems = (wrapper: ReturnType<typeof mountIntro>["wrapper"], label: string) =>
  wrapper.findAll(`ul[aria-label="${label}"] li`).map((item) => item.text());

const button = (wrapper: ReturnType<typeof mountIntro>["wrapper"], text: string) =>
  wrapper.findAll("button").find((b) => b.text() === text)!;

describe("StepIntro", () => {
  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
  });

  it("shows the step title", () => {
    const { wrapper } = mountIntro([{ title: "Before you start" }]);

    expect(wrapper.get("h2").text()).toBe("Before you start");
  });

  it("falls back to the wizard name when the step has no title", () => {
    const { wrapper } = mountIntro();

    expect(wrapper.get("h2").text()).toBe("Cohort Characterization");
  });

  it("shows the wizard description", () => {
    const { wrapper } = mountIntro();

    expect(wrapper.text()).toContain("Describe a cohort");
  });

  it("lists the inputs and outputs from the step config", () => {
    const { wrapper } = mountIntro([{ config: { inputs: ["Cohort A"], outputs: ["Table 1", "Plot"] } }]);

    expect(listItems(wrapper, "Required Inputs")).toEqual(["Cohort A"]);
    expect(listItems(wrapper, "Expected Outputs")).toEqual(["Table 1", "Plot"]);
  });

  it("falls back to the field labels for inputs, and no outputs, without a config", () => {
    const { wrapper } = mountIntro();

    expect(listItems(wrapper, "Required Inputs")).toEqual(["Target cohort", "Time window"]);
    expect(listItems(wrapper, "Expected Outputs")).toEqual([]);
  });

  it("Back on the first step returns to the selection page", async () => {
    const { store, wrapper } = mountIntro();

    await button(wrapper, "Back").trigger("click");

    expect(store.currentStepIndex).toBe(-1);
    expect(store.selectedWizard).toBeNull();
  });

  it("Start Wizard goes to the next step", async () => {
    const { store, wrapper } = mountIntro();

    await button(wrapper, "Start Wizard").trigger("click");

    expect(store.currentStepIndex).toBe(1);
  });

  it("shows an error when no wizard is selected", () => {
    const wrapper = mount(StepIntro, { global: { plugins: [pinia] } });

    expect(wrapper.get('[role="alert"]').text()).toBe("Error: No wizard selected. Please return to wizard selection.");
    expect(wrapper.find("button").exists()).toBe(false);
  });
});
