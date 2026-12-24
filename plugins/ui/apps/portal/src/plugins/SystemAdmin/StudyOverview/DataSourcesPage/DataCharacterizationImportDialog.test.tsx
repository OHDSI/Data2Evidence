import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import DataCharacterizationImportDialog, { checkDataCharacterizationFiles } from "./DataCharacterizationImportDialog";

const mockUpload = jest.fn();
const mockState = jest.fn();
const mockSetFeedback = jest.fn();
jest.mock("../../../../axios/api", () => ({
  api: {
    dataflow: {
      uploadDataCharacterization: (...args: unknown[]) => mockUpload(...args),
      getFlowRunState: (...args: unknown[]) => mockState(...args),
    },
  },
}));
jest.mock("../../../../constant", () => ({ ActionSelectorMap: {} }));
jest.mock("../../../../hooks", () => ({
  useResourceUploadConfig: () => [{ maxFileSizeBytes: 25 * 1024 * 1024 }, false],
}));
jest.mock("../../../../contexts", () => ({
  useFeedback: () => ({ setFeedback: mockSetFeedback }),
  useTranslation: () => ({
    getText: (key: string, params?: string[]) =>
      key === "DC_IMPORT_DIALOG__SUCCESS" ? "Imported for {0}" : params ? `${key}:${params.join("|")}` : key,
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
  }),
}));
jest.mock(
  "@portal/components",
  () => ({
    Alert: ({ message }: any) => <p data-testid="info">{message}</p>,
    Button: ({ text, onClick, disabled, loading }: any) => (
      <button onClick={onClick} disabled={disabled || loading}>
        {text}
      </button>
    ),
    Dialog: ({ title, feedback, children }: any) => (
      <div>
        <h2>{title}</h2>
        {feedback && <p data-testid="feedback">{feedback.message}</p>}
        {children}
      </div>
    ),
    TermsOfUseIcon: () => null,
  }),
  { virtual: true }
);

const file = (name = "achilles.zip", content = "x", type = "") => new File([content], name, { type });
const noCdm = { id: "ds-1", schemaOption: "no_cdm", studyDetail: { name: "Eastview" } } as any;
const show = (files = [file()], dataset = noCdm) => {
  const onClose = jest.fn();
  render(<DataCharacterizationImportDialog dataset={dataset} files={files} onClose={onClose} />);
  return onClose;
};
const buttons = () => screen.getAllByRole("button").map((button) => button.textContent);
const click = async (text: string) => {
  await act(async () => {
    fireEvent.click(screen.getByText(text));
  });
};
const poll = async () => {
  await act(async () => {
    jest.advanceTimersByTime(3000);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  [mockUpload, mockState, mockSetFeedback].forEach((mock) => mock.mockReset());
  mockUpload.mockResolvedValue({ flowRunId: "run-1" });
});
afterEach(() => jest.useRealTimers());

it("checks type, size, empty and name in the design's order", () => {
  const check = (...files: File[]) => checkDataCharacterizationFiles(files, 10);
  expect(check(file("a.json"))).toBe("type");
  expect(check(file("a.csv", "x", "text/html"))).toBe("type");
  expect(check(file("a.zip"), file("b.csv"))).toBe("type");
  expect(check(file("a.csv"), file("b.csv"), file("c.csv"), file("d.csv"))).toBe("type");
  expect(check(file("a#.csv", "123456"), file("b.csv", "123456"))).toBe("size");
  expect(check(file("a#.csv", ""))).toBe("empty");
  expect(check(file("a#(1).csv"))).toBe("name");
  expect(check(file("a.csv", "x", "application/vnd.ms-excel"), file("b.csv"), file("c.CSV"))).toBeUndefined();
});

it("lists every file and offers Cancel / Import", () => {
  show([file("a.csv"), file("b.csv"), file("c.csv")]);
  expect(screen.getAllByTestId("dc-import-file").map((row) => row.textContent)).toEqual([
    expect.stringContaining("a.csv"),
    expect.stringContaining("b.csv"),
    expect.stringContaining("c.csv"),
  ]);
  expect(buttons()).toEqual(["DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL", "DQD_IMPORT_DIALOG__IMPORT"]);
  expect(screen.queryByTestId("info")).toBeNull();
});

it("warns that it replaces the last run only where a run writes to the same place", () => {
  show([file()], { id: "ds-2", type: "webapi", schemaOption: "existing_cdm" });
  expect(screen.getByTestId("info").textContent).toBe("DC_IMPORT_DIALOG__REPLACES_RUN");
  cleanup();
  show([file()], { id: "ds-3", type: "hana__omop", schemaOption: "existing_cdm" });
  expect(screen.queryByTestId("info")).toBeNull();
});

it("reports success only after the results are loaded", async () => {
  mockState
    .mockResolvedValueOnce({ state: { type: "RUNNING" } })
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce({ state: { type: "COMPLETED" } });
  const onClose = show();
  await click("DQD_IMPORT_DIALOG__IMPORT");
  expect(screen.getByText("DQD_IMPORT_DIALOG__IMPORTING")).toBeTruthy();
  expect(screen.getByTestId("info").textContent).toBe("DC_IMPORT_DIALOG__LOADING");
  await poll();
  await poll();
  expect(onClose).not.toHaveBeenCalled();
  await poll();
  expect(onClose).toHaveBeenCalled();
  const { container } = render(<div>{mockSetFeedback.mock.calls[0][0].richMessage}</div>);
  expect(container.textContent).toBe("Imported for Eastview");
});

it("shows an error when loading fails", async () => {
  mockState.mockResolvedValue({ state: { type: "FAILED" } });
  const onClose = show();
  await click("DQD_IMPORT_DIALOG__IMPORT");
  await poll();
  expect(screen.getByTestId("feedback").textContent).toBe("DC_IMPORT_DIALOG__ERROR_LOAD_FAILED");
  expect(buttons()).toEqual(["DQD_IMPORT_DIALOG__DISMISS"]);
  expect([onClose.mock.calls.length, mockSetFeedback.mock.calls.length]).toEqual([0, 0]);
});

it.each([
  [{ code: "missing", missing: ["achilles_analysis"] }, "DC_IMPORT_DIALOG__ERROR_MISSING:achilles_analysis"],
  [{ code: "invalid" }, "DC_IMPORT_DIALOG__ERROR_INVALID"],
  [{ code: "blocked" }, "DQD_IMPORT_DIALOG__ERROR_BLOCKED"],
  [{ code: "no-vocabulary" }, "DC_IMPORT_DIALOG__ERROR_NO_VOCABULARY"],
  [{ code: "busy" }, "DC_IMPORT_DIALOG__ERROR_BUSY"],
  [undefined, "DQD_IMPORT_DIALOG__ERROR_FAILED"],
])("shows the server's answer %j", async (data, message) => {
  mockUpload.mockRejectedValue({ data });
  show();
  await click("DQD_IMPORT_DIALOG__IMPORT");
  expect(screen.getByTestId("feedback").textContent).toBe(message);
  expect(mockState).not.toHaveBeenCalled();
});
