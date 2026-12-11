// Tests for stores/wizard.ts, the Pinia port of context/WizardContext.tsx
// and hooks/useWizardBookmarkCache.ts (both removed in #3678; the line
// numbers below refer to them as they were on develop before that).
//
// The expected values come from the React code (see the line numbers on
// each case), not from the Vue store, so these tests check that the port
// behaves the same. Item-by-item notes: tmp/wizards-store-map.md.
//
// How to fill in a case:
//   1. Change `it.todo("...")` to `it("...", () => { ... })` (async if needed).
//   2. Arrange: set the store state the case starts from.
//   3. Act: call the action.
//   4. Assert: expect the values the React code would produce.
//
// Pattern copied from vue-mri-ui-lib/src/stores/__tests__/portalContext.test.ts.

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

// selectWizard loads the wizard through getWizardById; mock it so tests don't fetch.
vi.mock("../../config/wizardDefinitions", () => ({
  getWizardById: vi.fn(),
}));

// The token effect calls setTokenGetter; mock it so tests can check the call.
vi.mock("../../axios/request", () => ({
  setTokenGetter: vi.fn(),
}));

// The bookmark controller starts a request as soon as it gets a datasetId;
// mock the API it calls so tests don't hit the network.
vi.mock("../../api/wizardCohortApi", () => ({
  listPatientAnalyticsCohorts: vi.fn().mockResolvedValue([]),
}));

// A wizard with `stepCount` steps. Only `steps.length` matters to the store,
// so the steps themselves are minimal; extend if TypeScript asks for more fields.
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

  // ---------------------------------------------------------------------------
  // Initial state: WizardContext.tsx getInitialState, lines 37–42
  // ---------------------------------------------------------------------------
  describe("initial state", () => {
    // Expect: currentStepIndex -1, selectedWizardId null, selectedWizard null, formData {}
    it("starts on the selection page with no wizard and empty formData", () => {
      const store = useWizardStore();
      expect(store.currentStepIndex).toBe(-1);
      expect(store.selectedWizardId).toBeNull();
      expect(store.selectedWizard).toBeNull();
      expect(store.formData).toEqual({});
    });
  });

  describe("resetWizard", () => {
    // Arrange: a selected wizard at step 2 with formData
    // Expect: back to the initial state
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

  // ---------------------------------------------------------------------------
  // setCurrentStepIndex: lines 78–83
  // ---------------------------------------------------------------------------
  describe("setCurrentStepIndex", () => {
    // Expect: currentStepIndex becomes the given index, nothing else changes
    it("sets currentStepIndex to the given index", () => {
      const store = useWizardStore();
      store.setCurrentStepIndex(2);
      expect(store.currentStepIndex).toBe(2);
    });
  });

  // ---------------------------------------------------------------------------
  // updateFormData: lines 110–118
  // ---------------------------------------------------------------------------
  describe("updateFormData", () => {
    // Arrange:x formData { a: 1, b: 2 }; call updateFormData({ b: 3, c: 4 })
    // Expect: formData { a: 1, b: 3, c: 4 }
    it("merges new values into formData and keeps existing keys", () => {
      const store = useWizardStore();
      store.formData = { a: 1, b: 2 };
      store.updateFormData({ b: 3, c: 4 });
      expect(store.formData).toEqual({ a: 1, b: 3, c: 4 });
    });
  });

  // ---------------------------------------------------------------------------
  // selectWizard: lines 91–108
  // ---------------------------------------------------------------------------
  describe("selectWizard", () => {
    // Arrange: getWizardById resolves makeWizard("cohort", 3); formData has old values
    // Expect: selectedWizardId "cohort", selectedWizard is that wizard,
    //         currentStepIndex 0, formData {}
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

    // Expect: getWizardById called with ("cohort", <datasetId from the portalProps store>)
    it("passes the current datasetId to getWizardById", async () => {
      usePortalPropsStore().applyProps({ datasetId: "dataset-a" });
      const store = useWizardStore();
      vi.mocked(getWizardById).mockResolvedValue(makeWizard("cohort", 3));
      await store.selectWizard("cohort");
      expect(getWizardById).toHaveBeenCalledWith("cohort", "dataset-a");
    });

    // Arrange: getWizardById resolves undefined
    // Expect: selectedWizard null (React: `wizard || null`), currentStepIndex 0
    it("sets selectedWizard to null when the wizard is not found", async () => {
      const store = useWizardStore();
      vi.mocked(getWizardById).mockResolvedValue(undefined);

      await store.selectWizard("missing");

      expect(store.selectedWizard).toBeNull();
      expect(store.currentStepIndex).toBe(0);
    });

    // Arrange: getWizardById rejects with an Error; spy on console.error
    // Expect: the promise rejects with the same error,
    //         console.error called with "[Wizards] Failed to select wizard:" and the error,
    //         state unchanged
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

  // ---------------------------------------------------------------------------
  // goBack: lines 132–154
  // ---------------------------------------------------------------------------
  describe("goBack", () => {
    // Arrange: wizard with 3 steps at step 2
    // Expect: currentStepIndex 1, wizard still selected
    it("moves one step back from step 1 or later", () => {
      const store = useWizardStore();
      store.selectedWizardId = "cohort";
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 2;

      store.goBack();

      expect(store.currentStepIndex).toBe(1);
      expect(store.selectedWizardId).toBe("cohort");
    });

    // Arrange: wizard selected at step 0, formData { age: 40 }
    // Expect: currentStepIndex -1, selectedWizardId null, selectedWizard null,
    //         formData still { age: 40 } (kept on purpose, lines 129–130 and 146)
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
      // Kept on purpose so the user can resume (WizardContext.tsx lines 129–130)
      expect(store.formData).toEqual({ age: 40 });
    });

    // Arrange: initial state (step -1)
    // Expect: nothing changes
    it("does nothing on the selection page", () => {
      const store = useWizardStore();
      store.goBack();
      expect(store.currentStepIndex).toBe(-1);
    });
  });

  // ---------------------------------------------------------------------------
  // goForward: lines 162–185
  // ---------------------------------------------------------------------------
  describe("goForward", () => {
    // Arrange: initial state (step -1, no wizard)
    // Expect: currentStepIndex 0 (React allows this even with no wizard, lines 164–170)
    it("moves from the selection page to step 0", () => {
      const store = useWizardStore();
      store.goForward();
      expect(store.currentStepIndex).toBe(0);
    });

    // Arrange: wizard with 3 steps at step 0
    // Expect: currentStepIndex 1
    it("moves one step forward", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 0;

      store.goForward();

      expect(store.currentStepIndex).toBe(1);
    });

    // Arrange: wizard with 3 steps at step 2
    // Expect: currentStepIndex stays 2
    it("stays on the last step", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = 2;
      store.goForward();
      expect(store.currentStepIndex).toBe(2);
    });

    // Arrange: currentStepIndex 0, selectedWizard null
    // Expect: currentStepIndex stays 0
    it("does nothing at step 0+ when no wizard is selected", () => {
      const store = useWizardStore();
      store.currentStepIndex = 0;
      store.goForward();
      expect(store.currentStepIndex).toBe(0);
    });

    // Arrange: wizard with 0 steps at step 0
    // Expect: currentStepIndex stays 0
    it("does nothing when the wizard has no steps", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("empty", 0);
      store.currentStepIndex = 0;

      store.goForward();

      expect(store.currentStepIndex).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  // resetWizard: lines 120–122
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // currentStepConfig (React getCurrentStepConfig): lines 195–210
  // ---------------------------------------------------------------------------
  describe("currentStepConfig", () => {
    // Expect: steps[currentStepIndex]
    it("returns the config of the current step", () => {
      const store = useWizardStore();
      const wizard = makeWizard("cohort", 3);
      store.selectedWizard = wizard;
      store.currentStepIndex = 1;
      expect(store.currentStepConfig).toEqual(wizard.steps[1]);
    });

    // Expect: null at step -1
    it("returns null on the selection page", () => {
      const store = useWizardStore();
      store.selectedWizard = makeWizard("cohort", 3);
      store.currentStepIndex = -1;
      expect(store.currentStepConfig).toBeNull();
    });

    // Arrange: currentStepIndex 0, selectedWizard null
    // Expect: null
    it("returns null when no wizard is selected", () => {
      const store = useWizardStore();
      store.currentStepIndex = 0;
      expect(store.currentStepConfig).toBeNull();
    });

    // Arrange: wizard with 2 steps, currentStepIndex 5 (via setCurrentStepIndex)
    // Expect: null
    it("returns null when the index is out of range", () => {
      const store = useWizardStore();
      store.setCurrentStepIndex(5);
      store.selectedWizard = makeWizard("cohort", 2);
      expect(store.currentStepConfig).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // Effects: token (lines 53–57) and dataset reset (lines 66–72)
  // Change the portalProps store with applyProps, then `await nextTick()`
  // (from "vue") so the watchers run before you assert.
  // ---------------------------------------------------------------------------
  describe("portal props effects", () => {
    // Arrange: portalProps store has a getToken; create the wizard store
    // Expect: setTokenGetter called with that getToken
    it("passes getToken to setTokenGetter", () => {
      const getToken = async () => "token-a";
      usePortalPropsStore().applyProps({ getToken });
      useWizardStore();
      expect(setTokenGetter).toHaveBeenCalledWith(getToken);
    });

    // Arrange: wizard store created; then applyProps with a new getToken
    // Expect: setTokenGetter called again with the new getToken
    it("passes a new getToken to setTokenGetter when it changes", async () => {
      const portalProps = usePortalPropsStore();
      portalProps.applyProps({ getToken: async () => "token-a" });
      useWizardStore();
      const newGetToken = async () => "token-b";
      portalProps.applyProps({ getToken: newGetToken });
      await nextTick();
      expect(setTokenGetter).toHaveBeenCalledWith(newGetToken);
    });

    // Expect: setTokenGetter not called when getToken is undefined (React: `if (portalProps.getToken)`)
    it("does not call setTokenGetter without a getToken", () => {
      useWizardStore();
      expect(setTokenGetter).not.toHaveBeenCalled();
    });

    // Arrange: datasetId "a", wizard selected at step 1 with formData;
    //          then applyProps with datasetId "b"
    // Expect: back to the initial state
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

    // Arrange: wizard selected; applyProps with the same datasetId "a" again
    // Expect: state unchanged (React only resets when the value differs)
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

  // ---------------------------------------------------------------------------
  // Bookmark cache: hooks/useWizardBookmarkCache.ts
  // The controller itself is tested in services/__tests__/WizardBookmarkCacheController.test.ts;
  // here only check that the store wires it up correctly.
  // ---------------------------------------------------------------------------
  describe("bookmark cache", () => {
    // Expect: bookmarkCache.status "idle", items [] when there is no datasetId
    it("starts with an idle snapshot", () => {
      const store = useWizardStore();

      expect(store.bookmarkCache.status).toBe("idle");
      expect(store.bookmarkCache.items).toEqual([]);
    });

    // Arrange: applyProps with a datasetId; listPatientAnalyticsCohorts resolves some items
    // Expect: bookmarkCache updates (status "ready", those items) after the request finishes
    //         (useSyncExternalStore, line 21; setDataset, lines 23–25)
    it("loads bookmarks for the datasetId and updates the snapshot", async () => {
      const items = [{ id: "cohort-1" }] as unknown as PatientAnalyticsCohortListItem[];
      vi.mocked(listPatientAnalyticsCohorts).mockResolvedValueOnce(items);
      usePortalPropsStore().applyProps({ datasetId: "dataset-a" });

      const store = useWizardStore();

      await vi.waitFor(() => expect(store.bookmarkCache.status).toBe("ready"));
      expect(store.bookmarkCache.items).toEqual(items);
      expect(listPatientAnalyticsCohorts).toHaveBeenCalledWith("dataset-a", expect.any(AbortSignal));
    });

    // Arrange: no datasetId
    // Expect: ensureBookmarkCache() and refreshBookmarkCache() reject with
    //         "A dataset is required to load Wizard bookmarks" (lines 29–34)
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
