import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WizardDefinition, WizardStepConfig } from "../../types/wizard";
import { useWizardStore } from "../wizard";
import { usePortalPropsStore } from "../portalProps";
import { getWizardById } from "../../config/wizardDefinitions";
import { setTokenGetter } from "../../axios/request";
import { nextTick } from "vue";
import { listPatientAnalyticsCohorts, type PatientAnalyticsCohortListItem } from "../../api/wizardCohortApi";
import { WizardBookmarkCacheController } from "../../services/WizardBookmarkCacheController";

vi.mock("../../config/wizardDefinitions", () => ({
  getWizardById: vi.fn(),
}));

vi.mock("../../axios/request", () => ({
  setTokenGetter: vi.fn(),
}));

vi.mock("../../api/wizardCohortApi", () => ({
  listPatientAnalyticsCohorts: vi.fn().mockResolvedValue([]),
}));

const makeWizard = (id: string, stepCount: number): WizardDefinition =>
  ({
    id,
    steps: Array.from({ length: stepCount }, (_, i) => ({ type: "intro", id: `step-${i}` })) as WizardStepConfig[],
  }) as WizardDefinition;

describe("stores/wizard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("starts on the selection page with no wizard and empty formData", () => {
      const store = useWizardStore();
      expect(store.currentStepIndex).toBe(-1);
      expect(store.selectedWizardId).toBeNull();
      expect(store.selectedWizard).toBeNull();
      expect(store.formData).toEqual({});
    });
  });

  describe("resetWizard", () => {
    it("puts all four values back to the initial state", () => {
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 2;
      store.formData = { age: 40 };

      store.resetWizard();

      expect(store.currentStepIndex).toBe(-1);
      expect(store.selectedWizardId).toBeNull();
      expect(store.selectedWizard).toBeNull();
      expect(store.formData).toEqual({});
    });
  });

  describe("setCurrentStepIndex", () => {
    it("sets currentStepIndex to the given index", () => {
      const store = useWizardStore();
      store.setCurrentStepIndex(2);
      expect(store.currentStepIndex).toBe(2);
    });
  });

  describe("updateFormData", () => {
    it("merges new values into formData and keeps existing keys", () => {
      const store = useWizardStore();
      store.formData = { a: 1, b: 2 };
      store.updateFormData({ b: 3, c: 4 });
      expect(store.formData).toEqual({ a: 1, b: 3, c: 4 });
    });
  });

  describe("selectWizard", () => {
    it("loads the wizard, goes to step 0 and clears formData", async () => {
      const store = useWizardStore();
      const wizard = makeWizard("cohort", 3);
      vi.mocked(getWizardById).mockResolvedValue(wizard);
      store.formData = { old: "value" };
      await store.selectWizard("cohort");
      expect(store.selectedWizardId).toBe("cohort");
      expect(store.selectedWizard).toEqual(wizard);
      expect(store.currentStepIndex).toBe(0);
      expect(store.formData).toEqual({});
    });

    it("passes the current datasetId to getWizardById", async () => {
      usePortalPropsStore().applyProps({ datasetId: "dataset-a" });
      const store = useWizardStore();
      vi.mocked(getWizardById).mockResolvedValue(makeWizard("cohort", 3));
      await store.selectWizard("cohort");
      expect(getWizardById).toHaveBeenCalledWith("cohort", "dataset-a");
    });

    it("sets selectedWizard to null when the wizard is not found", async () => {
      const store = useWizardStore();
      vi.mocked(getWizardById).mockResolvedValue(undefined);

      await store.selectWizard("missing");

      expect(store.selectedWizard).toBeNull();
      expect(store.currentStepIndex).toBe(0);
    });

    it("logs and rethrows when loading fails, without changing state", async () => {
      const store = useWizardStore();
      const error = new Error("network down");
      vi.mocked(getWizardById).mockRejectedValue(error);
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(store.selectWizard("cohort")).rejects.toBe(error);

      expect(consoleError).toHaveBeenCalledWith("[Wizards] Failed to select wizard:", error);
      expect(store.selectedWizardId).toBeNull();
      expect(store.currentStepIndex).toBe(-1);
      consoleError.mockRestore();
    });
  });

  describe("goBack", () => {
    it("moves one step back from step 1 or later", () => {
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 2;

      store.goBack();

      expect(store.currentStepIndex).toBe(1);
      expect(store.selectedWizardId).toBe("cohort");
    });

    it("returns to the selection page from step 0, clears the wizard and keeps formData", () => {
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 0;
      store.formData = { age: 40 };

      store.goBack();

      expect(store.currentStepIndex).toBe(-1);
      expect(store.selectedWizardId).toBeNull();
      expect(store.selectedWizard).toBeNull();
      expect(store.formData).toEqual({ age: 40 });
    });

    it("does nothing on the selection page", () => {
      const store = useWizardStore();
      store.goBack();
      expect(store.currentStepIndex).toBe(-1);
    });
  });

  describe("goForward", () => {
    it("moves from the selection page to step 0", () => {
      const store = useWizardStore();
      store.goForward();
      expect(store.currentStepIndex).toBe(0);
    });

    it("moves one step forward", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 0;

      store.goForward();

      expect(store.currentStepIndex).toBe(1);
    });

    it("stays on the last step", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 2;
      store.goForward();
      expect(store.currentStepIndex).toBe(2);
    });

    it("does nothing at step 0+ when no wizard is selected", () => {
      const store = useWizardStore();
      store.currentStepIndex = 0;
      store.goForward();
      expect(store.currentStepIndex).toBe(0);
    });

    it("does nothing when the wizard has no steps", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("empty", 0);
      store.currentStepIndex = 0;

      store.goForward();

      expect(store.currentStepIndex).toBe(0);
    });
  });

  describe("currentStepConfig", () => {
    it("returns the config of the current step", () => {
      const store = useWizardStore();
      const wizard = makeWizard("cohort", 3);
      store.selectedWizard = wizard;
      store.currentStepIndex = 1;
      expect(store.currentStepConfig).toEqual(wizard.steps[1]);
    });

    it("returns null on the selection page", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = -1;
      expect(store.currentStepConfig).toBeNull();
    });

    it("returns null when no wizard is selected", () => {
      const store = useWizardStore();
      store.currentStepIndex = 0;
      expect(store.currentStepConfig).toBeNull();
    });

    it("returns null when the index is out of range", () => {
      const store = useWizardStore();
      store.setCurrentStepIndex(5);
      store.selectedWizard = makeWizard("cohort", 2);
      expect(store.currentStepConfig).toBeNull();
    });
  });

  describe("portal props effects", () => {
    it("passes getToken to setTokenGetter", () => {
      const getToken = async () => "token-a";
      usePortalPropsStore().applyProps({ getToken });
      useWizardStore();
      expect(setTokenGetter).toHaveBeenCalledWith(getToken);
    });

    it("passes a new getToken to setTokenGetter when it changes", async () => {
      const portalProps = usePortalPropsStore();
      portalProps.applyProps({ getToken: async () => "token-a" });
      useWizardStore();
      const newGetToken = async () => "token-b";
      portalProps.applyProps({ getToken: newGetToken });
      await nextTick();
      expect(setTokenGetter).toHaveBeenCalledWith(newGetToken);
    });

    it("does not call setTokenGetter without a getToken", () => {
      useWizardStore();
      expect(setTokenGetter).not.toHaveBeenCalled();
    });

    it("resets the wizard when datasetId changes", async () => {
      const portalProps = usePortalPropsStore();
      portalProps.applyProps({ datasetId: "dataset-a" });
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 1;
      store.formData = { age: 40 };

      portalProps.applyProps({ datasetId: "dataset-b" });
      await nextTick();

      expect(store.currentStepIndex).toBe(-1);
      expect(store.selectedWizardId).toBeNull();
      expect(store.selectedWizard).toBeNull();
      expect(store.formData).toEqual({});
    });

    it("does not reset when datasetId stays the same", async () => {
      const portalProps = usePortalPropsStore();
      portalProps.applyProps({ datasetId: "dataset-a" });
      const store = useWizardStore();
      store.currentStepIndex = 1;

      portalProps.applyProps({ datasetId: "dataset-a" });
      await nextTick();

      expect(store.currentStepIndex).toBe(1);
    });
  });

  describe("bookmark cache", () => {
    it("starts with an idle snapshot", () => {
      const store = useWizardStore();

      expect(store.bookmarkCache.status).toBe("idle");
      expect(store.bookmarkCache.items).toEqual([]);
    });

    it("loads bookmarks for the datasetId and updates the snapshot", async () => {
      const items = [{ id: "cohort-1" }] as unknown as PatientAnalyticsCohortListItem[];
      vi.mocked(listPatientAnalyticsCohorts).mockResolvedValueOnce(items);
      usePortalPropsStore().applyProps({ datasetId: "dataset-a" });

      const store = useWizardStore();

      await vi.waitFor(() => expect(store.bookmarkCache.status).toBe("ready"));
      expect(store.bookmarkCache.items).toEqual(items);
      expect(listPatientAnalyticsCohorts).toHaveBeenCalledWith("dataset-a", expect.any(AbortSignal));
    });

    it("ensureBookmarkCache and refreshBookmarkCache throw without a datasetId", () => {
      const store = useWizardStore();

      expect(() => store.ensureBookmarkCache()).toThrow("A dataset is required to load Wizard bookmarks");
      expect(() => store.refreshBookmarkCache()).toThrow("A dataset is required to load Wizard bookmarks");
    });

    it("disposeBookmarkCache disposes the controller", () => {
      const dispose = vi.spyOn(WizardBookmarkCacheController.prototype, "dispose");
      const store = useWizardStore();

      store.disposeBookmarkCache();

      expect(dispose).toHaveBeenCalled();
      dispose.mockRestore();
    });
  });
});
