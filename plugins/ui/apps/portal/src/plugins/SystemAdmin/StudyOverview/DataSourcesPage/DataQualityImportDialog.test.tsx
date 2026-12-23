import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DataQualityImportDialog, { checkDataQualityFile } from "./DataQualityImportDialog";

const mockUpload = jest.fn();
const mockSetFeedback = jest.fn();
jest.mock("../../../../axios/api", () => ({
  api: { dataflow: { uploadDataQuality: (...args: unknown[]) => mockUpload(...args) } },
}));
jest.mock("../../../../hooks", () => ({
  useResourceUploadConfig: () => [{ maxFileSizeBytes: 25 * 1024 * 1024, allowedExtensions: ["json"] }, false],
}));
jest.mock("../../../../contexts", () => ({
  useFeedback: () => ({ setFeedback: mockSetFeedback }),
  useTranslation: () => ({
    getText: (key: string, params?: string[]) =>
      key === "DQD_IMPORT_DIALOG__SUCCESS" ? "Imported for {0}" : params ? `${key}:${params.join("|")}` : key,
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
  }),
}));
jest.mock(
  "@portal/components",
  () => {
    const MockReact = require("react");
    return {
      Alert: () => null,
      Button: (props: any) =>
        MockReact.createElement(
          "button",
          { onClick: props.onClick, disabled: props.disabled || props.loading, "data-loading": !!props.loading },
          props.text
        ),
      Dialog: (props: any) =>
        MockReact.createElement(
          "div",
          null,
          MockReact.createElement("h2", null, props.title),
          props.feedback?.message &&
            MockReact.createElement("div", { "data-testid": "feedback", "data-type": props.feedback.type }, props.feedback.message),
          props.children
        ),
      TermsOfUseIcon: () => null,
    };
  },
  { virtual: true }
);

const json = (content = "{}", name = "dqd_results.json", type = "application/json") =>
  new File([content], name, { type });
const dataset = { id: "ds-1", studyDetail: { name: "Eastview Diabetes Registry" } } as any;
const show = (file = json(), onClose = jest.fn()) => {
  render(<DataQualityImportDialog dataset={dataset} file={file} onClose={onClose} />);
  return onClose;
};
const buttons = () => screen.getAllByRole("button").map((button) => button.textContent);

beforeEach(() => {
  mockUpload.mockReset();
  mockSetFeedback.mockReset();
});

describe("checkDataQualityFile", () => {
  it("checks type, size, empty and name in the design's order", () => {
    const max = 10;
    expect(checkDataQualityFile(json("{}", "dqd_results.pdf", "application/pdf"), max)).toBe("type");
    expect(checkDataQualityFile(json("{}", "dqd_results.json", "text/html"), max)).toBe("type");
    expect(checkDataQualityFile(json("x".repeat(11), "dqd#big.json"), max)).toBe("size");
    expect(checkDataQualityFile(json("", "dqd#empty.json"), max)).toBe("empty");
    expect(checkDataQualityFile(json("{}", "dqd#results(final).json"), max)).toBe("name");
    expect(checkDataQualityFile(json("{}", "dqd results_v2-final.JSON", ""), max)).toBeUndefined();
  });
});

describe("DataQualityImportDialog", () => {
  it("shows the file and Cancel / Import, as in the design", () => {
    show();
    expect(screen.getByText("DQD_IMPORT_DIALOG__TITLE")).toBeTruthy();
    expect(screen.getByTestId("dqd-import-file").textContent).toContain("dqd_results.json");
    expect(screen.getByTestId("dqd-import-file").textContent).toContain("JSON");
    expect(buttons()).toEqual(["DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL", "DQD_IMPORT_DIALOG__IMPORT"]);
    expect(screen.queryByTestId("feedback")).toBeNull();
  });

  it("shows a browser check error with a red file field and only Dismiss, without uploading", () => {
    const onClose = show(json("{}", "dqd_results.pdf", "application/pdf"));
    expect(screen.getByTestId("feedback").textContent).toBe("DQD_IMPORT_DIALOG__ERROR_TYPE");
    expect(screen.getByTestId("dqd-import-file").className).toContain("--error");
    expect(buttons()).toEqual(["DQD_IMPORT_DIALOG__DISMISS"]);
    fireEvent.click(screen.getByText("DQD_IMPORT_DIALOG__DISMISS"));
    expect(onClose).toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("names the configured limit in the size error", () => {
    show(json("x".repeat(25 * 1024 * 1024 + 1)));
    expect(screen.getByTestId("feedback").textContent).toBe("DQD_IMPORT_DIALOG__ERROR_SIZE:25 MB");
  });

  it("imports, shows Importing… meanwhile, then closes with a toast naming the data source", async () => {
    let finish: (value: unknown) => void = () => undefined;
    mockUpload.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const file = json();
    const onClose = show(file);

    fireEvent.click(screen.getByText("DQD_IMPORT_DIALOG__IMPORT"));
    const importing = await screen.findByText("DQD_IMPORT_DIALOG__IMPORTING");
    expect(importing.getAttribute("data-loading")).toBe("true");
    expect(screen.getByText("DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL")).toBeTruthy();
    expect(mockUpload.mock.calls[0].slice(0, 2)).toEqual(["ds-1", file]);

    finish({ flowRunId: "run-1" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const toast = mockSetFeedback.mock.calls[0][0];
    expect(toast).toMatchObject({ type: "success", variant: "alert" });
    const { container } = render(<div>{toast.richMessage}</div>);
    expect(container.textContent).toBe("Imported for Eastview Diabetes Registry");
    expect(container.querySelector("strong")?.textContent).toBe("Eastview Diabetes Registry");
  });

  it.each([
    ["corrupt", "DQD_IMPORT_DIALOG__ERROR_CORRUPTED"],
    ["invalid", "DQD_IMPORT_DIALOG__ERROR_INVALID"],
    ["blocked", "DQD_IMPORT_DIALOG__ERROR_BLOCKED"],
    ["scan-unavailable", "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_SCAN_UNAVAILABLE"],
    ["dataset-not-found", "DQD_IMPORT_DIALOG__ERROR_FAILED"],
    [undefined, "DQD_IMPORT_DIALOG__ERROR_FAILED"],
  ])("shows the server's %s answer and offers only Dismiss", async (code, message) => {
    mockUpload.mockRejectedValue(code ? { status: 400, data: { code } } : "Network Error");
    show();
    fireEvent.click(screen.getByText("DQD_IMPORT_DIALOG__IMPORT"));
    expect((await screen.findByTestId("feedback")).textContent).toBe(message);
    expect(buttons()).toEqual(["DQD_IMPORT_DIALOG__DISMISS"]);
    expect(mockSetFeedback).not.toHaveBeenCalled();
  });

  it("stops the import when cancelled", async () => {
    mockUpload.mockReturnValue(new Promise(() => undefined));
    const onClose = show();
    fireEvent.click(screen.getByText("DQD_IMPORT_DIALOG__IMPORT"));
    await screen.findByText("DQD_IMPORT_DIALOG__IMPORTING");
    fireEvent.click(screen.getByText("DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL"));
    expect(onClose).toHaveBeenCalled();
  });
});
