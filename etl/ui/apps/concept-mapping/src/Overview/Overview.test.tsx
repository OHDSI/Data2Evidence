import { describe, expect, test, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ConceptMappingContext, ConceptMappingDispatchContext } from "../Context/ConceptMappingContext";
import { renderWithProviders } from "../test/render";
import { initialState } from "../Context/ConceptMappingContext";
import { ACTION_TYPES } from "../Context/reducers";
import { ConceptMappingState } from "../types";
import { SourceData } from "../types/source";

// Keep the Overview render light: stub the portal primitives and the heavy child tree so
// these tests exercise Overview's own wiring (rehydrate + dataset unification) in isolation.
vi.mock("@portal/components", () => ({
  Snackbar: () => null,
}));

vi.mock("../axios/api", () => ({
  api: {
    systemPortal: { getDatasets: vi.fn() },
  },
}));

// Keeps the props Overview passed to the wizard, so tests can call its callbacks.
const stepFlow = vi.hoisted(() => ({ props: {} as any }));
vi.mock("../Steps/StepFlow", () => ({
  StepFlow: (props: any) => {
    stepFlow.props = props;
    return <div data-testid="wizard-stepper" />;
  },
}));

import { Overview } from "./Overview";
import { api } from "../axios/api";

const getDatasets = api.systemPortal.getDatasets as ReturnType<typeof vi.fn>;

const datasets = [
  { id: "ds-A", databaseCode: "dbA", schemaName: "sA", studyDetail: { name: "Dataset A" } },
  { id: "ds-B", databaseCode: "dbB", schemaName: "sB", studyDetail: { name: "Dataset B" } },
];

describe("Overview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDatasets.mockResolvedValue([]);
  });

  test("rehydrates the wizard slice from persisted data on reopen", async () => {
    const data: ConceptMappingState = {
      ...initialState,
      columnMapping: { sourceCode: "code", sourceName: "name", sourceFrequency: "", description: "" },
      csvData: {
        name: "codes.csv",
        columns: ["code", "name"],
        data: [{ code: "A1", name: "Aspirin", status: "unchecked" } as any],
      },
      wizard: {
        currentStep: 2,
        sourceType: "csv",
        sourceData: { type: "csv", name: "codes.csv", columns: ["code", "name"], rows: [{ code: "A1", name: "Aspirin" }] },
        datasetId: "ds-B",
        loadRecommendationByDefault: true,
        mappingStarted: true,
      },
    };

    const { dispatch } = renderWithProviders(<Overview data={data} />);
    await screen.findByTestId("wizard-stepper");

    const actions = dispatch.mock.calls.map((c: any[]) => c[0]);
    expect(actions).toContainEqual({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: data.wizard.sourceData });
    expect(actions).toContainEqual({ type: ACTION_TYPES.SET_DATASET_ID, payload: "ds-B" });
    expect(actions).toContainEqual({ type: ACTION_TYPES.SET_LOAD_RECOMMENDATION, payload: true });
  });

  test("renders the wizard directly with no tab menu (no Configuration/Saved-mappings tabs, no dataset dropdown)", async () => {
    getDatasets.mockResolvedValue(datasets);
    renderWithProviders(<Overview />);
    await screen.findByTestId("wizard-stepper");
    // No tab menu and no header dataset selector remain - the wizard is rendered directly and
    // Step 1 (mocked away here) is the only dataset selector.
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  // #3624: Step 1 asks for a save before its new source has rendered. The host must get the
  // data with that source, not the data from before it.
  describe("auto-save after a source file change", () => {
    const source: SourceData = { type: "csv", name: "codes.csv", columns: ["code"], rows: [{ code: "A1" }], stored: true };
    const withSource = (sourceData: SourceData | null): ConceptMappingState => ({
      ...initialState,
      wizard: { ...initialState.wizard, sourceData, sourceType: sourceData?.type ?? null },
    });
    const ui = (state: ConceptMappingState, onRequestAutoSave: any) => (
      <ConceptMappingContext.Provider value={state}>
        <ConceptMappingDispatchContext.Provider value={vi.fn()}>
          <Overview onChange={vi.fn()} onRequestAutoSave={onRequestAutoSave} />
        </ConceptMappingDispatchContext.Provider>
      </ConceptMappingContext.Provider>
    );

    test("waits for the new source, then hands the host the data to save", async () => {
      const onRequestAutoSave = vi.fn().mockResolvedValue(true);
      const { rerender } = render(ui(withSource(null), onRequestAutoSave));
      await screen.findByTestId("wizard-stepper");

      stepFlow.props.onRequestAutoSave(source);
      // A render that still has the old source must not save.
      rerender(ui({ ...withSource(null), columnMapping: { ...initialState.columnMapping } }, onRequestAutoSave));
      expect(onRequestAutoSave).not.toHaveBeenCalled();

      rerender(ui(withSource(source), onRequestAutoSave));
      expect(onRequestAutoSave).toHaveBeenCalledTimes(1);
      expect(onRequestAutoSave.mock.calls[0][0].wizard.sourceData).toBe(source);

      // Only once per request.
      rerender(ui({ ...withSource(source), columnMapping: { ...initialState.columnMapping } }, onRequestAutoSave));
      expect(onRequestAutoSave).toHaveBeenCalledTimes(1);
    });

    test("after a delete, saves once the source is gone", async () => {
      const onRequestAutoSave = vi.fn().mockResolvedValue(true);
      const { rerender } = render(ui(withSource(source), onRequestAutoSave));
      await screen.findByTestId("wizard-stepper");

      stepFlow.props.onRequestAutoSave(null);
      rerender(ui(withSource(null), onRequestAutoSave));
      expect(onRequestAutoSave).toHaveBeenCalledTimes(1);
      expect(onRequestAutoSave.mock.calls[0][0].wizard.sourceData).toBeNull();
    });

    test("tells the wizard whether the host saved", async () => {
      const onRequestAutoSave = vi
        .fn()
        .mockResolvedValueOnce("too-large")
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(undefined);
      const { rerender } = render(ui(withSource(null), onRequestAutoSave));
      await screen.findByTestId("wizard-stepper");

      const tooLarge = stepFlow.props.onRequestAutoSave(source);
      rerender(ui(withSource(source), onRequestAutoSave));
      await expect(tooLarge).resolves.toBe("too-large");

      const failed = stepFlow.props.onRequestAutoSave(null);
      rerender(ui(withSource(null), onRequestAutoSave));
      await expect(failed).resolves.toBe("failed");

      // A host that returns nothing counts as saved.
      const saved = stepFlow.props.onRequestAutoSave(source);
      rerender(ui(withSource(source), onRequestAutoSave));
      await expect(saved).resolves.toBe("saved");
    });

    test("offers no auto-save to the wizard when the host has none", async () => {
      render(ui(withSource(null), undefined));
      await screen.findByTestId("wizard-stepper");
      expect(stepFlow.props.onRequestAutoSave).toBeUndefined();
    });
  });
});
