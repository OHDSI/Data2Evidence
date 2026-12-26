import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../test/render";

// `Checkbox` wraps the `d4l-checkbox` Stencil custom element (scoped, not shadow-DOM).
// It only hydrates real light-DOM content (input + visible label) once the host shell
// registers the element via `registerWebComponents` (see apps/portal/src/index.tsx) -
// something this app's unit tests never bootstrap. Without that, jsdom renders it as an
// inert, childless custom element, so its `label` text is unqueryable. Mirroring the
// existing convention in this monorepo (see apps/portal UserOverview.test.tsx and
// apps/concept-sets TerminologyList.test.tsx), stub it with a plain, real DOM control.
vi.mock("@portal/components", () => ({
  Checkbox: (props: any) => (
    <label>
      <input type="checkbox" checked={props.checked} onChange={props.onChange} />
      {props.label}
    </label>
  ),
}));

// The CSV is read with readCsvFile and its original stored through api.nodeFile (#3624).
// Both are mocked so each test decides how they resolve; the uploader itself is the real
// ui-react FileUpload, driven through its hidden file input.
const { mockRead, mockSave, mockApi } = vi.hoisted(() => ({
  mockRead: vi.fn(),
  mockSave: vi.fn(),
  mockApi: { nodeFile: { upload: vi.fn(), delete: vi.fn(), download: vi.fn() } },
}));
vi.mock("../utils/sourceFile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/sourceFile")>()),
  readCsvFile: mockRead,
  saveBase64File: mockSave,
}));
vi.mock("../axios/api", () => ({ api: mockApi }));

const parsed = { meta: { fields: ["code", "name"] }, data: [{ code: "A1", name: "Aspirin" }] };
const csvFile = () => new File(["x".repeat(2048)], "codes.csv", { type: "text/csv" });
function chooseFile(container: HTMLElement, file: File) {
  const input = container.querySelector(".d2e-file-upload input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

import { Step1Source } from "./Step1Source";
import { ConceptMappingContext, ConceptMappingDispatchContext, initialState } from "../Context/ConceptMappingContext";
import type { AutoSaveResult } from "../types/source";
import { EmptyCsvFileError } from "../utils/sourceFile";
import { ACTION_TYPES } from "../Context/reducers";

const datasets = [{ id: "ds-1", studyDetail: { name: "Demo" }, databaseCode: "db", schemaName: "s" } as any];

describe("Step1Source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("default state shows both source options (the drop zone being the CSV one), the dataset panel and the info callout", () => {
    renderWithProviders(<Step1Source datasets={datasets} onResetDownstream={vi.fn()} />);
    expect(screen.getByText(/Browse files/i)).toBeInTheDocument();
    expect(screen.getByText("Supported file types: CSV")).toBeInTheDocument();
    expect(screen.getByText(/Connect an SQL or Python output node/i)).toBeInTheDocument();
    expect(screen.getByText("1. Data source")).toBeInTheDocument();
    expect(screen.getByText("2. Select a dataset")).toBeInTheDocument();
    expect(screen.getByText(/can't be changed once you start mapping/i)).toBeInTheDocument();
  });

  test("dataset options are listed alphabetically, whatever order the API returned", () => {
    const unsorted = [
      { id: "ds-3", studyDetail: { name: "Zurich cohort" } },
      { id: "ds-1", studyDetail: { name: "alpha cohort" } },
      { id: "ds-2", studyDetail: { name: "Munich cohort" } },
    ] as any[];
    renderWithProviders(<Step1Source datasets={unsorted} onResetDownstream={vi.fn()} />);

    fireEvent.mouseDown(screen.getByRole("combobox"));

    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "alpha cohort",
      "Munich cohort",
      "Zurich cohort",
    ]);
  });

  test("dataset Select is disabled once mapping has started", () => {
    const state = {
      ...initialState,
      wizard: { ...initialState.wizard, mappingStarted: true },
    };
    renderWithProviders(<Step1Source datasets={datasets} onResetDownstream={vi.fn()} />, { state });
    expect(screen.getByRole("combobox")).toHaveAttribute("aria-disabled", "true");
  });

  test("a chosen CSV is read and stored on the node, then bridges rows into csvData with status 'unchecked'", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({ status: "ok" });
    const onRequestAutoSave = vi.fn().mockResolvedValue("saved");
    const { dispatch, container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());

    await screen.findByText(/Complete/);
    const actions = dispatch.mock.calls.map((c: any[]) => c[0]);
    // Source data is stored on the wizard slice, marked as stored on the node...
    expect(actions).toContainEqual({
      type: ACTION_TYPES.SET_SOURCE_DATA,
      payload: {
        type: "csv",
        name: "codes.csv",
        size: 2048,
        columns: ["code", "name"],
        rows: [{ code: "A1", name: "Aspirin" }],
        stored: true,
      },
    });
    // ...and the rows are bridged into csvData (what Step 3's MappingTable/Save read), each
    // tagged status: "unchecked" with a stable sourceRowId.
    const initialDataAction = actions.find((a: any) => a.type === ACTION_TYPES.SET_INITAL_DATA);
    expect(initialDataAction.payload.data[0]).toMatchObject({ code: "A1", name: "Aspirin", status: "unchecked" });
    expect(initialDataAction.payload.data[0].sourceRowId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(mockApi.nodeFile.upload).toHaveBeenCalledWith("node-1", expect.any(File), expect.any(Object));
    // The save waits for exactly the source that was dispatched.
    expect(onRequestAutoSave).toHaveBeenCalledTimes(1);
    const sourceAction = actions.find((a: any) => a.type === ACTION_TYPES.SET_SOURCE_DATA);
    expect(onRequestAutoSave.mock.calls[0][0]).toBe(sourceAction.payload);
  });

  test("while uploading, the uploading card replaces the drop zone and shows the progress, then 'Processing' at 100%", async () => {
    mockRead.mockResolvedValue(parsed);
    let progress: (p: number) => void = () => undefined;
    mockApi.nodeFile.upload.mockImplementation((_n: string, _f: File, options: any) => {
      progress = options.onProgress;
      return new Promise(() => undefined); // never finishes in this test
    });
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText("codes.csv")).toBeInTheDocument();
    expect(screen.getByText(/2\.0 KB · Uploading 0%/)).toBeInTheDocument();
    expect(container.querySelector(".d2e-file-upload")).toBeNull();
    expect(screen.queryByText(/Connect an SQL or Python output node/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove file" })).toBeEnabled();

    act(() => progress(45));
    expect(screen.getByText(/Uploading 45%/)).toBeInTheDocument();
    act(() => progress(100));
    expect(screen.getByText(/2\.0 KB · Processing/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove file" })).toBeDisabled();
  });

  test("the stored card shows 'Complete' with tick, download and delete, and no drop zone", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText(/2\.0 KB · Complete/)).toBeInTheDocument();
    expect(screen.getByTestId("CheckCircleIcon")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download file" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete file" })).toBeInTheDocument();
    expect(container.querySelector(".d2e-file-upload")).toBeNull();
  });

  test("without a node to store on (local harness), the CSV is only read and offers no download", async () => {
    mockRead.mockResolvedValue(parsed);
    const { container } = renderWithProviders(<Step1Source datasets={datasets} onResetDownstream={vi.fn()} />);
    chooseFile(container, csvFile());

    expect(await screen.findByText(/Complete/)).toBeInTheDocument();
    expect(mockApi.nodeFile.upload).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Download file" })).not.toBeInTheDocument();
  });

  test("a non-CSV file shows the 'Upload failed.' card in place of the drop zone and sets no source", async () => {
    const { dispatch, container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, new File(["x"], "bad.exe", { type: "application/octet-stream" }));

    expect(await screen.findByText("Upload failed.")).toBeInTheDocument();
    expect(screen.getByText("This file type isn't supported. Only these file types can be added: CSV.")).toBeInTheDocument();
    expect(container.querySelector(".d2e-file-upload")).toBeNull();
    expect(mockApi.nodeFile.upload).not.toHaveBeenCalled();
    expect(dispatch.mock.calls.some((c: any[]) => c[0]?.type === ACTION_TYPES.SET_SOURCE_DATA && c[0].payload)).toBe(false);

    // Dismissing the error card brings the drop zone back.
    fireEvent.click(screen.getByRole("button", { name: "Delete file" }));
    expect(container.querySelector(".d2e-file-upload")).not.toBeNull();
  });

  test("an unreadable CSV shows the 'damaged or unsupported' message, cancels the upload and clears the source", async () => {
    mockRead.mockRejectedValue(new Error("The file has no columns"));
    let signal: AbortSignal | undefined;
    mockApi.nodeFile.upload.mockImplementation(
      (_n: string, _f: File, options: any) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.signal.addEventListener("abort", () => reject(new Error("canceled")));
        })
    );
    const { dispatch, container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText(/It may be damaged or saved in a unsupported format/)).toBeInTheDocument();
    expect(signal?.aborted).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
  });

  // #3624: at 100% the server stores the file even if the browser cancels, so it must be removed instead.
  test("an unreadable CSV that was already fully sent isn't cancelled: it's stored, then removed", async () => {
    let failRead: (error: Error) => void = () => undefined;
    mockRead.mockImplementation(() => new Promise((_resolve, reject) => (failRead = reject)));
    let signal: AbortSignal | undefined;
    let finishUpload: () => void = () => undefined;
    mockApi.nodeFile.upload.mockImplementation(
      (_n: string, _f: File, options: any) =>
        new Promise((resolve, reject) => {
          signal = options.signal;
          options.onProgress(100);
          finishUpload = () => resolve({});
          options.signal.addEventListener("abort", () => reject(new Error("canceled")));
        })
    );
    mockApi.nodeFile.delete.mockResolvedValue({});
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());

    await waitFor(() => expect(mockApi.nodeFile.upload).toHaveBeenCalled());
    failRead(new Error("The file has no columns"));
    finishUpload();

    expect(await screen.findByText(/It may be damaged or saved in a unsupported format/)).toBeInTheDocument();
    expect(signal?.aborted).toBe(false);
    expect(mockApi.nodeFile.delete).toHaveBeenCalledWith("node-1", "codes.csv");
  });

  // #3624: the same wording as #3508 resource uploads.
  const EMPTY_MESSAGE = "This file is empty. Check the file or choose a different one.";

  test("a 0-byte CSV shows the empty message without reading or storing it", async () => {
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, new File([], "codes.csv", { type: "text/csv" }));

    expect(await screen.findByText(EMPTY_MESSAGE)).toBeInTheDocument();
    expect(screen.getByText("Upload failed.")).toBeInTheDocument();
    expect(mockRead).not.toHaveBeenCalled();
    expect(mockApi.nodeFile.upload).not.toHaveBeenCalled();
  });

  test("a CSV with only blank lines shows the empty message and cancels the upload", async () => {
    mockRead.mockRejectedValue(new EmptyCsvFileError());
    let signal: AbortSignal | undefined;
    mockApi.nodeFile.upload.mockImplementation(
      (_n: string, _f: File, options: any) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.signal.addEventListener("abort", () => reject(new Error("canceled")));
        })
    );
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText(EMPTY_MESSAGE)).toBeInTheDocument();
    expect(signal?.aborted).toBe(true);
  });

  test("a failed upload shows the 'couldn't be uploaded' message and sets no source", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockRejectedValue({ status: 500 });
    const { dispatch, container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText(/This file couldn't be uploaded/)).toBeInTheDocument();
    expect(dispatch).toHaveBeenCalledWith({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
  });

  test("cancelling while uploading brings the drop zone back with no error and no source", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockImplementation(
      (_n: string, _f: File, options: any) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(new Error("canceled")));
        })
    );
    const onRequestAutoSave = vi.fn().mockResolvedValue("saved");
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());
    fireEvent.click(await screen.findByRole("button", { name: "Remove file" }));

    await waitFor(() => expect(container.querySelector(".d2e-file-upload")).not.toBeNull());
    expect(screen.queryByText("Upload failed.")).not.toBeInTheDocument();
    expect(onRequestAutoSave).not.toHaveBeenCalled();
  });

  test("deleting the stored file removes it from the node, clears the source and saves", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.delete.mockResolvedValue({});
    const onResetDownstream = vi.fn();
    const onRequestAutoSave = vi.fn().mockResolvedValue("saved");
    const { dispatch, container } = renderWithProviders(
      <Step1Source
        datasets={datasets}
        onResetDownstream={onResetDownstream}
        nodeId="node-1"
        onRequestAutoSave={onRequestAutoSave}
      />
    );
    chooseFile(container, csvFile());
    fireEvent.click(await screen.findByRole("button", { name: "Delete file" }));

    await waitFor(() => expect(container.querySelector(".d2e-file-upload")).not.toBeNull());
    expect(mockApi.nodeFile.delete).toHaveBeenCalledWith("node-1", "codes.csv");
    expect(dispatch).toHaveBeenCalledWith({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
    expect(onResetDownstream).toHaveBeenCalled();
    expect(onRequestAutoSave).toHaveBeenCalledTimes(2); // after the upload and after the delete
    expect(onRequestAutoSave).toHaveBeenLastCalledWith(null);
  });

  // #3624: a replacement uploaded before the delete's save finished could be undone by that save.
  test("after a delete, the card stays without download or delete until the save finishes", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.delete.mockResolvedValue({});
    let finishSave: (result: string) => void = () => undefined;
    const onRequestAutoSave = vi
      .fn()
      .mockResolvedValueOnce("saved") // after the upload
      .mockImplementationOnce(() => new Promise((resolve) => (finishSave = resolve))); // after the delete
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());
    fireEvent.click(await screen.findByRole("button", { name: "Delete file" }));

    await waitFor(() => expect(onRequestAutoSave).toHaveBeenLastCalledWith(null));
    expect(screen.getByText("codes.csv")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete file" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download file" })).not.toBeInTheDocument();
    expect(container.querySelector(".d2e-file-upload")).toBeNull();

    finishSave("saved");
    await waitFor(() => expect(container.querySelector(".d2e-file-upload")).not.toBeNull());
    expect(screen.queryByText("codes.csv")).not.toBeInTheDocument();
  });

  // #3624: a CSV so large the dataflow save is rejected can never be kept in the flow.
  test("a failed save after the upload undoes it: the stored file is removed and the error card shows", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.delete.mockResolvedValue({});
    const onRequestAutoSave = vi.fn().mockResolvedValue("failed");
    const { dispatch, container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText("Upload failed.")).toBeInTheDocument();
    expect(screen.getByText("This file couldn't be uploaded. Try again, or choose a different file.")).toBeInTheDocument();
    expect(screen.queryByText(/Complete/)).not.toBeInTheDocument();
    expect(mockApi.nodeFile.delete).toHaveBeenCalledWith("node-1", "codes.csv");
    expect(dispatch).toHaveBeenLastCalledWith({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
  });

  test("a save rejected for its size (413) says the file is too large", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.delete.mockResolvedValue({});
    const onRequestAutoSave = vi.fn().mockResolvedValue("too-large");
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText("File too large · Failed")).toBeInTheDocument();
    expect(screen.getByText("Upload failed.")).toBeInTheDocument();
    expect(mockApi.nodeFile.delete).toHaveBeenCalledWith("node-1", "codes.csv");
  });

  test("shows Processing while the dataflow saves after the upload", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    let finishSave: (result: AutoSaveResult) => void = () => undefined;
    const onRequestAutoSave = vi.fn(() => new Promise<AutoSaveResult>((resolve) => (finishSave = resolve)));
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());

    expect(await screen.findByText(/Processing/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove file" })).toBeDisabled();
    finishSave("saved");
    expect(await screen.findByText(/Complete/)).toBeInTheDocument();
  });

  test("a failed save after a delete says the change wasn't saved", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.delete.mockResolvedValue({});
    const onRequestAutoSave = vi.fn().mockResolvedValueOnce("saved").mockResolvedValueOnce("failed");
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" onRequestAutoSave={onRequestAutoSave} />
    );
    chooseFile(container, csvFile());
    fireEvent.click(await screen.findByRole("button", { name: "Delete file" }));

    expect(await screen.findByText("Your change couldn't be saved. Save the dataflow to try again.")).toBeInTheDocument();
    expect(container.querySelector(".d2e-file-upload")).not.toBeNull();
  });

  test("a failed delete keeps the stored card and shows an error", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.delete.mockRejectedValue({ status: 500 });
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());
    fireEvent.click(await screen.findByRole("button", { name: "Delete file" }));

    expect(await screen.findByText("This file couldn't be removed. Try again later.")).toBeInTheDocument();
    expect(screen.getByText("codes.csv")).toBeInTheDocument();
  });

  test("download fetches the stored original and saves it under its own name", async () => {
    mockRead.mockResolvedValue(parsed);
    mockApi.nodeFile.upload.mockResolvedValue({});
    mockApi.nodeFile.download.mockResolvedValue({ fileName: "codes.csv", contentType: "text/csv", data: "YQ==" });
    const { container } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />
    );
    chooseFile(container, csvFile());
    fireEvent.click(await screen.findByRole("button", { name: "Download file" }));

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith("codes.csv", "YQ==", "text/csv"));
    expect(mockApi.nodeFile.download).toHaveBeenCalledWith("node-1", "codes.csv");
  });

  test("reopening an older CSV source that was never stored shows its card without a download button", () => {
    const state = {
      ...initialState,
      wizard: {
        ...initialState.wizard,
        sourceType: "csv" as const,
        sourceData: { type: "csv" as const, name: "old.csv", size: 512, columns: ["code"], rows: [] },
      },
    };
    renderWithProviders(<Step1Source datasets={datasets} onResetDownstream={vi.fn()} nodeId="node-1" />, { state });

    expect(screen.getByText("old.csv")).toBeInTheDocument();
    expect(screen.getByText(/512 B · Complete/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download file" })).not.toBeInTheDocument();
  });

  test("clicking the unlink icon on the connected-node card calls onDisconnectSource", () => {
    const sourceNode = { name: "My Py2Table", type: "py2table_node", description: "produces rows", map: { a: [] } };
    const onDisconnectSource = vi.fn();
    renderWithProviders(
      <Step1Source
        datasets={datasets}
        onResetDownstream={vi.fn()}
        sourceNode={sourceNode}
        onDisconnectSource={onDisconnectSource}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Remove the connection on the canvas/i }));

    expect(onDisconnectSource).toHaveBeenCalledTimes(1);
  });

  test("when the connected node disappears (disconnected) while a node source was set, it clears sourceData and resets downstream", () => {
    const sourceNode = { name: "My Py2Table", type: "py2table_node", description: "produces rows", map: { a: [] } };
    // Pre-seeded exactly as this node's derived SourceData would already look, mirroring the
    // "reopening with an unchanged connected node" fixture above.
    const state = {
      ...initialState,
      wizard: {
        ...initialState.wizard,
        sourceType: "node" as const,
        sourceData: {
          type: "node" as const,
          columns: ["a"],
          nodeMeta: { name: "My Py2Table", type: "py2table_node", description: "produces rows" },
        },
      },
    };
    const onResetDownstream = vi.fn();
    const { dispatch, rerender } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={sourceNode} />,
      { state }
    );
    expect(onResetDownstream).not.toHaveBeenCalled();

    // The node disappears - either via the unlink button (flow removes the edge) or the user
    // deleting the canvas edge directly while this drawer is open. Either way, `sourceNode`
    // (derived from the canvas) goes to undefined while stale node sourceData remains.
    rerender(
      <ConceptMappingContext.Provider value={state}>
        <ConceptMappingDispatchContext.Provider value={dispatch}>
          <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={undefined} />
        </ConceptMappingDispatchContext.Provider>
      </ConceptMappingContext.Provider>
    );

    expect(onResetDownstream).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
  });

  test("connected py2table node shows name, friendly node type, description and the removal hint", () => {
    const sourceNode = { name: "My Py2Table", type: "py2table_node", description: "produces rows", map: { a: [] } };
    renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} sourceNode={sourceNode} />
    );
    expect(screen.getByText("My Py2Table")).toBeInTheDocument();
    expect(screen.getByText(/Node type:\s*Python to table node/i)).toBeInTheDocument();
    expect(screen.getByText(/Description:\s*produces rows/i)).toBeInTheDocument();
    expect(screen.getByText(/Please remove connection if you would like to upload a CSV file/i)).toBeInTheDocument();
  });

  test("connected sql node shows the friendly 'Database query node' type and manual column entry", () => {
    const sourceNode = { name: "SQL", type: "sql_node", description: "" }; // no result → null columns
    renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={vi.fn()} sourceNode={sourceNode} />
    );
    expect(screen.getByText(/Node type:\s*Database query node/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter source columns/i)).toBeInTheDocument();
  });

  test("shows the load-recommendation checkbox", () => {
    renderWithProviders(<Step1Source datasets={datasets} onResetDownstream={vi.fn()} />);
    expect(screen.getByText(/Load concept recommendation by default/i)).toBeInTheDocument();
  });

  test("reopening with an unchanged connected node does not reset downstream or re-dispatch source data", () => {
    const sourceNode = { name: "My Py2Table", type: "py2table_node", description: "produces rows", map: { a: [] } };
    // Pre-seeded exactly as this node's derived SourceData would already look - simulating
    // a drawer reopen for a node connected (and mapped) in a prior session.
    const state = {
      ...initialState,
      wizard: {
        ...initialState.wizard,
        sourceData: {
          type: "node" as const,
          columns: ["a"],
          nodeMeta: { name: "My Py2Table", type: "py2table_node", description: "produces rows" },
        },
      },
    };
    const onResetDownstream = vi.fn();
    const { dispatch } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={sourceNode} />,
      { state }
    );

    expect(onResetDownstream).not.toHaveBeenCalled();
    expect(dispatch.mock.calls.some((call: any[]) => call[0]?.type === ACTION_TYPES.SET_SOURCE_DATA)).toBe(false);
  });

  test("connecting a genuinely different node resets downstream and dispatches new source data", () => {
    const sourceNode = { name: "New Node", type: "py2table_node", description: "new", map: { x: [] } };
    // Pre-seeded with a different node's SourceData, so this connection is a real change.
    const state = {
      ...initialState,
      wizard: {
        ...initialState.wizard,
        sourceData: {
          type: "node" as const,
          columns: ["old"],
          nodeMeta: { name: "Old Node", type: "py2table_node", description: "old" },
        },
      },
    };
    const onResetDownstream = vi.fn();
    const { dispatch } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={sourceNode} />,
      { state }
    );

    expect(onResetDownstream).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({
      type: ACTION_TYPES.SET_SOURCE_DATA,
      payload: {
        type: "node",
        columns: ["x"],
        nodeMeta: { name: "New Node", type: "py2table_node", description: "new" },
      },
    });
  });

  test("swapping to a different no-columns node does not reuse the previous node's manually-typed columns", () => {
    const nodeA = { name: "SQL A", type: "sql_node", description: "" };
    const nodeB = { name: "SQL B", type: "sql_node", description: "" };
    const onResetDownstream = vi.fn();
    const { dispatch, rerender } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={nodeA} />
    );

    // Type manual columns for node A.
    fireEvent.change(screen.getByLabelText(/Enter source columns/i), { target: { value: "col1,col2" } });

    // Swap to a different node while the component stays mounted (same Provider tree, so
    // refs/local state persist across this update - unlike the unmount+remount case covered
    // by the "reopening" test above). `renderWithProviders` doesn't itself expose a
    // props-only rerender, so the same Provider wrapping is reconstructed here directly.
    rerender(
      <ConceptMappingContext.Provider value={initialState}>
        <ConceptMappingDispatchContext.Provider value={dispatch}>
          <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={nodeB} />
        </ConceptMappingDispatchContext.Provider>
      </ConceptMappingContext.Provider>
    );

    // The manual-columns input itself must reset to empty for the new node...
    expect(screen.getByLabelText(/Enter source columns/i)).toHaveValue("");

    // ...and the dispatch for node B must not carry node A's typed columns.
    const lastSourceDataCall = dispatch.mock.calls
      .filter((call: any[]) => call[0]?.type === ACTION_TYPES.SET_SOURCE_DATA)
      .pop();
    expect(lastSourceDataCall?.[0]?.payload).toEqual({
      type: "node",
      columns: [],
      nodeMeta: { name: "SQL B", type: "sql_node", description: "" },
    });
  });

  test("reopening a manual-columns node rehydrates its persisted columns instead of resetting them", () => {
    const sourceNode = { name: "SQL", type: "sql_node", description: "" }; // no result → null columns
    // Pre-seeded exactly as this node's derived SourceData would already look, with columns
    // the user had previously typed in by hand - simulating a drawer reopen.
    const state = {
      ...initialState,
      wizard: {
        ...initialState.wizard,
        sourceData: {
          type: "node" as const,
          columns: ["col1", "col2"],
          nodeMeta: { name: "SQL", type: "sql_node", description: "" },
        },
      },
    };
    const onResetDownstream = vi.fn();
    const { dispatch } = renderWithProviders(
      <Step1Source datasets={datasets} onResetDownstream={onResetDownstream} sourceNode={sourceNode} />,
      { state }
    );

    expect(onResetDownstream).not.toHaveBeenCalled();
    expect(dispatch.mock.calls.some((call: any[]) => call[0]?.type === ACTION_TYPES.SET_SOURCE_DATA)).toBe(false);
    expect(screen.getByLabelText(/Enter source columns/i)).toHaveValue("col1, col2");
  });
});
