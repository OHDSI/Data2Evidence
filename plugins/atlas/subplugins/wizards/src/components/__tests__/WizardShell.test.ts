import { createPinia, setActivePinia, type Pinia } from "pinia";
import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StepType, WizardDefinition, WizardStepConfig } from "../../types/wizard";
import { useWizardStore } from "../../stores/wizard";
import { usePortalPropsStore } from "../../stores/portalProps";
import WizardShell from "../WizardShell.vue";

const introState = vi.hoisted(() => ({ shouldThrow: false }));
vi.mock("../StepIntro.vue", async () => {
  const { defineComponent, h } = await import("vue");
  return {
    default: defineComponent({
      name: "StepIntro",
      setup() {
        if (introState.shouldThrow) {
          throw new Error("boom");
        }
        return () => h("div", "StepIntro (not ported yet)");
      },
    }),
  };
});

vi.mock("../StepSelection.vue", async () => {
  const { defineComponent, h } = await import("vue");
  return {
    default: defineComponent({ name: "StepSelection", setup: () => () => h("div", "StepSelection") }),
  };
});

const makeWizard = (id: string, types: string[]): WizardDefinition =>
  ({
    id,
    steps: types.map((type, i) => ({ type: type as StepType, id: `step-${i}` })) as WizardStepConfig[],
  }) as WizardDefinition;

let pinia: Pinia;

const mountShell = () => mount(WizardShell, { global: { plugins: [pinia] } });

const SHELL = '[data-testid="wizard-shell"]';
const button = (wrapper: ReturnType<typeof mountShell>, text: string) =>
  wrapper.findAll("button").find((b) => b.text() === text)!;
const hasClass = (wrapper: ReturnType<typeof mountShell>, name: string) =>
  wrapper
    .get(SHELL)
    .classes()
    .some((c) => c === name || c.startsWith(`_${name}_`));

describe("WizardShell", () => {
  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    introState.shouldThrow = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("step switching", () => {
    it("shows the selection page at step -1", () => {
      const wrapper = mountShell();

      expect(wrapper.text()).toContain("StepSelection");
    });

    it("shows the component for the current step's type", () => {
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", ["intro", "form"]);
      store.currentStepIndex = 0;

      const wrapper = mountShell();

      expect(wrapper.text()).toContain("StepIntro");
    });

    it("redirects to the selection page when a step index has no wizard", async () => {
      const store = useWizardStore();
      store.currentStepIndex = 0;

      const wrapper = mountShell();
      await flushPromises();

      expect(store.currentStepIndex).toBe(-1);
      expect(console.warn).toHaveBeenCalledWith("[Wizards] No wizard selected, redirecting to selection page");
      expect(wrapper.text()).toContain("StepSelection");
    });
  });

  describe("configuration errors", () => {
    it("shows an error for an unknown step type, and goes back to selection", async () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["not-a-step"]);
      store.currentStepIndex = 0;

      const wrapper = mountShell();

      expect(wrapper.text()).toContain("Configuration Error");
      expect(wrapper.text()).toContain("Unknown step type: not-a-step");

      await button(wrapper, "Back to Selection").trigger("click");

      expect(store.currentStepIndex).toBe(-1);
    });

    it("shows an error when the step index is out of range", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["intro", "form"]);
      store.currentStepIndex = 5;

      const wrapper = mountShell();

      expect(wrapper.text()).toContain("Unable to load step configuration");
      expect(console.error).toHaveBeenCalledWith(
        "[Wizards] Invalid step configuration: ",
        expect.objectContaining({ selectedWizard: "cohort", currentStepIndex: 5 }),
      );
    });
  });

  describe("error boundary", () => {
    it("shows the fallback when a step crashes", async () => {
      introState.shouldThrow = true;
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["intro"]);
      store.currentStepIndex = 0;

      const wrapper = mountShell();
      await flushPromises();

      expect(wrapper.text()).toContain("Something went wrong");
      expect(wrapper.text()).toContain("boom");
      expect(console.error).toHaveBeenCalledWith(
        "[Wizards] Error caught by ErrorBoundary:",
        expect.any(Error),
        expect.anything(),
      );
    });

    it("Try Again clears the error and resets the wizard", async () => {
      introState.shouldThrow = true;
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", ["intro"]);
      store.currentStepIndex = 0;
      const wrapper = mountShell();
      await flushPromises();

      await button(wrapper, "Try Again").trigger("click");

      expect(store.currentStepIndex).toBe(-1);
      expect(store.selectedWizard).toBeNull();
      expect(wrapper.text()).not.toContain("Something went wrong");
      expect(wrapper.text()).toContain("StepSelection");
    });
  });

  describe("Atlas layout", () => {
    it("adds the Atlas classes on the selection page, without the step marker", () => {
      usePortalPropsStore().applyProps({ isAtlas: true });

      const wrapper = mountShell();

      expect(hasClass(wrapper, "atlasShell")).toBe(true);
      expect(hasClass(wrapper, "atlasSelectionShell")).toBe(true);
      expect(wrapper.get(SHELL).attributes("data-atlas-wizard-step")).toBeUndefined();
    });

    it("marks the shell while a wizard step is open in Atlas", () => {
      usePortalPropsStore().applyProps({ isAtlas: true });
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["intro"]);
      store.currentStepIndex = 0;

      const wrapper = mountShell();

      expect(hasClass(wrapper, "atlasShell")).toBe(true);
      expect(hasClass(wrapper, "atlasSelectionShell")).toBe(false);
      expect(wrapper.get(SHELL).attributes("data-atlas-wizard-step")).toBe("");
    });

    it("has no Atlas classes outside Atlas", () => {
      const wrapper = mountShell();

      expect(hasClass(wrapper, "shell")).toBe(true);
      expect(hasClass(wrapper, "atlasShell")).toBe(false);
      expect(wrapper.get(SHELL).attributes("data-atlas-wizard-step")).toBeUndefined();
    });

    it("draws its own page and card when Atlas mounts it as its own page (no surface)", () => {
      usePortalPropsStore().applyProps({ isAtlas: true });

      const wrapper = mountShell();

      expect(hasClass(wrapper, "atlasShell")).toBe(true);
      expect(hasClass(wrapper, "atlasPageShell")).toBe(true);
    });

    it("keeps the Analysis page's own page and card inside the Analysis tabs", () => {
      usePortalPropsStore().applyProps({ isAtlas: true, hostContext: { surface: "analysis-tabs" } });

      const wrapper = mountShell();

      expect(hasClass(wrapper, "atlasShell")).toBe(true);
      expect(hasClass(wrapper, "atlasPageShell")).toBe(false);
    });

    it("does not draw the Atlas page outside Atlas", () => {
      usePortalPropsStore().applyProps({ hostContext: {} });

      const wrapper = mountShell();

      expect(hasClass(wrapper, "atlasPageShell")).toBe(false);
    });
  });

  describe("Atlas height fit", () => {
    const shellHeight = (wrapper: ReturnType<typeof mountShell>) =>
      (wrapper.get(SHELL).element as HTMLElement).style.getPropertyValue("--wizard-shell-height");

    it("sets --wizard-shell-height on a wizard step in Atlas", async () => {
      usePortalPropsStore().applyProps({ isAtlas: true });
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["intro"]);
      store.currentStepIndex = 0;

      const wrapper = mountShell();
      await flushPromises();
      window.dispatchEvent(new Event("resize"));

      expect(shellHeight(wrapper)).toMatch(/^\d+px$/);
    });

    it("removes --wizard-shell-height when going back to the selection page", async () => {
      usePortalPropsStore().applyProps({ isAtlas: true });
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["intro"]);
      store.currentStepIndex = 0;
      const wrapper = mountShell();
      await flushPromises();
      window.dispatchEvent(new Event("resize"));

      store.currentStepIndex = -1;
      await flushPromises();
      window.dispatchEvent(new Event("resize"));

      expect(shellHeight(wrapper)).toBe("");
    });

    it("does not set --wizard-shell-height outside Atlas", async () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", ["intro"]);
      store.currentStepIndex = 0;

      const wrapper = mountShell();
      await flushPromises();
      window.dispatchEvent(new Event("resize"));

      expect(shellHeight(wrapper)).toBe("");
    });
  });
});
