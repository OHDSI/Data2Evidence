import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DatasetResourceUploadConfirmDialog from "./DatasetResourceUploadConfirmDialog";

const mockAddResource = jest.fn();
const mockCheckResource = jest.fn();

jest.mock("../../../../../contexts", () => ({
  useTranslation: () => ({
    getText: (key: string, params?: string[]) => (params ? `${key}:${params.join("|")}` : key),
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
    locale: "en",
  }),
}));

jest.mock("../../../../../axios/api", () => ({
  api: {
    systemPortal: {
      addResource: (...args: unknown[]) => mockAddResource(...args),
      checkResource: (...args: unknown[]) => mockCheckResource(...args),
    },
  },
}));

// Simple stand-ins for the design-system dialog and button: the banner is
// rendered as a "feedback" element so the tests can read it.
jest.mock("ui-react", () => {
  const MockReact = require("react");
  return {
    Button: (props: any) =>
      MockReact.createElement(
        "button",
        { onClick: props.onClick, disabled: props.disabled || props.loading, "data-loading": !!props.loading },
        props.children
      ),
    Dialog: (props: any) =>
      props.open
        ? MockReact.createElement(
            "div",
            null,
            props.banner &&
              MockReact.createElement(
                "div",
                { "data-testid": "feedback", "data-type": props.banner.severity },
                props.banner.title,
                props.banner.message
              ),
            props.children,
            props.actions
          )
        : null,
  };
});

const CONFIG = {
  maxFileSizeBytes: 25 * 1024 * 1024,
  allowedExtensions: ["pdf", "csv", "json", "xlsx", "docx", "sql", "md", "txt"],
};
const TYPE_ERROR =
  "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_TYPE:PDF, CSV, JSON, XLSX, DOCX, SQL, MD, and TXT";
const ADD = "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ADD";

// Pass null to simulate a config that failed to load.
const renderDialog = (fileName: string, config: typeof CONFIG | null = CONFIG, content = "content") =>
  render(
    <DatasetResourceUploadConfirmDialog
      datasetId="ds-1"
      file={new File([content], fileName)}
      uploadConfig={config ?? undefined}
      open
    />
  );

describe("DatasetResourceUploadConfirmDialog", () => {
  beforeEach(() => {
    mockAddResource.mockReset();
    mockCheckResource.mockReset();
    mockCheckResource.mockResolvedValue({ result: "clean" });
  });

  // The content check reads the file, so wait until the Add button is enabled.
  const waitForCheck = () => waitFor(() => expect(screen.getByText(ADD)).not.toBeDisabled());

  it("lets an allowed file be added, whatever the extension's case", async () => {
    renderDialog("data.CSV");

    await waitForCheck();
    expect(screen.queryByTestId("feedback")).not.toBeInTheDocument();
  });

  it.each(["analysis.R", "setup.sh", "program.exe", "report.pdf.exe", "Makefile"])(
    "rejects %s with the type error and offers only Cancel",
    async (fileName) => {
      renderDialog(fileName);

      expect(await screen.findByTestId("feedback")).toHaveTextContent(TYPE_ERROR);
      expect(screen.getByTestId("feedback")).toHaveAttribute("data-type", "error");
      expect(screen.queryByText(ADD)).not.toBeInTheDocument();
      expect(screen.getByText("DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL")).toBeInTheDocument();
    }
  );

  it("lists only the configured types in the error", async () => {
    renderDialog("cohort.json", { ...CONFIG, allowedExtensions: ["pdf", "csv"] });

    expect(await screen.findByTestId("feedback")).toHaveTextContent(
      "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_TYPE:PDF and CSV"
    );
  });

  it("rejects a file name with unsupported characters, offers only Cancel, and doesn't ask the backend", async () => {
    renderDialog("Ärzte#1.txt");

    expect(await screen.findByTestId("feedback")).toHaveTextContent(
      "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_NAME"
    );
    expect(screen.queryByText(ADD)).not.toBeInTheDocument();
    expect(mockCheckResource).not.toHaveBeenCalled();
  });

  it("rejects an empty file and offers only Cancel", async () => {
    renderDialog("notes.txt", CONFIG, "");

    expect(await screen.findByTestId("feedback")).toHaveTextContent(
      "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_EMPTY"
    );
    expect(screen.queryByText(ADD)).not.toBeInTheDocument();
  });

  it("rejects a file whose content doesn't match its type and offers only Cancel", async () => {
    renderDialog("report.pdf", CONFIG, "MZ this is not a PDF");

    expect(await screen.findByTestId("feedback")).toHaveTextContent(
      "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_CORRUPTED"
    );
    expect(screen.queryByText(ADD)).not.toBeInTheDocument();
  });

  // Copilot review: a read failure used to escape the check unhandled, which
  // left Add enabled with no check done. It must block Add instead.
  it("rejects a file the browser can't read and offers only Cancel", async () => {
    const readAsArrayBuffer = jest
      .spyOn(FileReader.prototype, "readAsArrayBuffer")
      .mockImplementation(function (this: FileReader) {
        setTimeout(() => this.onerror?.(new ProgressEvent("error") as ProgressEvent<FileReader>), 0);
      });
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      renderDialog("notes.txt", CONFIG, "readable in theory");

      expect(await screen.findByTestId("feedback")).toHaveTextContent(
        "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_CORRUPTED"
      );
      expect(screen.queryByText(ADD)).not.toBeInTheDocument();
      expect(mockCheckResource).not.toHaveBeenCalled();
    } finally {
      readAsArrayBuffer.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("accepts a file whose content matches its type", async () => {
    renderDialog("report.pdf", CONFIG, "%PDF-1.7\n1 0 obj");

    await waitForCheck();
    expect(screen.queryByTestId("feedback")).not.toBeInTheDocument();
  });

  // A 10-byte limit stands in for 25 MB, so the test doesn't build a huge file.
  const TINY_LIMIT = { ...CONFIG, maxFileSizeBytes: 10 };

  it("rejects a file over the limit, naming the limit, and offers only Cancel", async () => {
    renderDialog("data.csv", { ...CONFIG, maxFileSizeBytes: 5 * 1024 * 1024 }, "x".repeat(5 * 1024 * 1024 + 1));

    expect(await screen.findByTestId("feedback")).toHaveTextContent(
      "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_TOO_LARGE:5 MB"
    );
    expect(screen.queryByText(ADD)).not.toBeInTheDocument();
  });

  it("accepts a file of exactly the limit", async () => {
    renderDialog("data.csv", TINY_LIMIT, "x".repeat(10));

    await waitForCheck();
    expect(screen.queryByTestId("feedback")).not.toBeInTheDocument();
  });

  it("shows only the type error for a file that is the wrong type and too large", async () => {
    renderDialog("program.exe", TINY_LIMIT, "x".repeat(11));

    expect(await screen.findByTestId("feedback")).toHaveTextContent(TYPE_ERROR);
    expect(screen.getByTestId("feedback")).not.toHaveTextContent("ERROR_TOO_LARGE");
  });

  it("leaves the check to the backend when the config could not be loaded", async () => {
    renderDialog("analysis.R", null);

    await waitForCheck();
    expect(screen.queryByTestId("feedback")).not.toBeInTheDocument();
  });

  it("shows the backend's rejection without the status code prefix", async () => {
    mockAddResource.mockRejectedValue({
      data: { message: "400 - This file type isn't supported. Upload a PDF or CSV file." },
    });
    renderDialog("analysis.R", null);
    await waitForCheck();

    fireEvent.click(screen.getByText(ADD));

    await waitFor(() =>
      expect(screen.getByTestId("feedback")).toHaveTextContent(
        /^This file type isn't supported\. Upload a PDF or CSV file\.$/
      )
    );
  });

  describe("malware scan before Add", () => {
    it("sends a file that passes the rules to the backend check", async () => {
      renderDialog("notes.txt");

      await waitForCheck();
      expect(mockCheckResource).toHaveBeenCalledWith("ds-1", expect.any(File));
    });

    it("doesn't send a file that already failed a rule", async () => {
      renderDialog("analysis.R");

      await screen.findByTestId("feedback");
      expect(mockCheckResource).not.toHaveBeenCalled();
    });

    it("shows a spinner on Add while the scan runs", async () => {
      let finishScan: (value: { result: string }) => void = () => undefined;
      mockCheckResource.mockReturnValue(new Promise((resolve) => (finishScan = resolve)));
      renderDialog("notes.txt");

      await waitFor(() => expect(mockCheckResource).toHaveBeenCalled());
      expect(screen.getByText(ADD)).toHaveAttribute("data-loading", "true");

      finishScan({ result: "clean" });
      await waitForCheck();
    });

    it("blocks an infected file before Add and offers only Cancel", async () => {
      mockCheckResource.mockResolvedValue({ result: "infected" });
      renderDialog("notes.txt");

      expect(await screen.findByTestId("feedback")).toHaveTextContent(
        "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_BLOCKED"
      );
      expect(screen.queryByText(ADD)).not.toBeInTheDocument();
    });

    it.each([
      ["the scanner is unavailable", () => mockCheckResource.mockResolvedValue({ result: "unavailable" })],
      ["the check request fails", () => mockCheckResource.mockRejectedValue(new Error("Network Error"))],
    ])("fails closed when %s", async (_label, setUp) => {
      setUp();
      renderDialog("notes.txt");

      expect(await screen.findByTestId("feedback")).toHaveTextContent(
        "DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_SCAN_UNAVAILABLE"
      );
      expect(screen.queryByText(ADD)).not.toBeInTheDocument();
    });

    it("shows the backend's own message when it rejects the file", async () => {
      mockCheckResource.mockRejectedValue({ data: { message: "400 - This file is empty." } });
      renderDialog("notes.txt", null);

      expect(await screen.findByTestId("feedback")).toHaveTextContent(/^This file is empty\.$/);
    });

    it("shows a spinner on Add during the upload", async () => {
      mockAddResource.mockReturnValue(new Promise(() => undefined));
      renderDialog("notes.txt");
      await waitForCheck();

      fireEvent.click(screen.getByText(ADD));

      await waitFor(() => expect(screen.getByText(ADD)).toHaveAttribute("data-loading", "true"));
    });
  });

  describe("stored name", () => {
    const uploadAndClose = async (fileName: string) => {
      const onClose = jest.fn();
      render(
        <DatasetResourceUploadConfirmDialog
          datasetId="ds-1"
          file={new File(["content"], fileName)}
          uploadConfig={CONFIG}
          onClose={onClose}
          open
        />
      );
      await waitForCheck();
      fireEvent.click(screen.getByText(ADD));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      return onClose.mock.calls[0];
    };

    it("reports the name the backend stored the file under", async () => {
      // e.g. a duplicate the backend stored with a numbered suffix
      mockAddResource.mockResolvedValue({ fileName: "notes (1).txt" });
      const [type, resource] = await uploadAndClose("notes.txt");

      expect(type).toBe("success");
      expect(resource.name).toBe("notes (1).txt");
    });

    it("falls back to the picked file's name if the backend doesn't say", async () => {
      mockAddResource.mockResolvedValue({});
      const [, resource] = await uploadAndClose("notes.txt");

      expect(resource.name).toBe("notes.txt");
    });
  });
});
