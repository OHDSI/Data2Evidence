import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import DatasetResourcesDialog from "./DatasetResourcesDialog";

const RESOURCES = [
  { name: "concept_mappings.csv", size: "174 B", type: "CSV" },
  { name: "dqd_results.json", size: "18.4 MB", type: "JSON" },
  { name: "Transform Fhir patient to omop person.pdf", size: "900 KB", type: "PDF" },
  { name: "analysis10.md", size: "2 KB", type: "MD" },
  { name: "analysis9.md", size: "1 KB", type: "MD" },
];
let mockResources = RESOURCES;
let mockLoading = false;
const mockDownloadResource = jest.fn();

jest.mock("../../../../contexts", () => ({
  useTranslation: () => ({
    getText: (key: string, params?: string[]) => (params ? `${key}:${params.join("|")}` : key),
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
    locale: "en",
  }),
  useFeedback: () => ({ setSuccessFeedback: jest.fn() }),
}));

jest.mock("../../../../hooks", () => {
  const MockReact = require("react");
  return {
    useDatasetResources: () => [mockResources, mockLoading, undefined],
    useResourceUploadConfig: () => [undefined],
    useDialogHelper: (initial: boolean) => {
      const [open, setOpen] = MockReact.useState(initial);
      return [open, () => setOpen(true), () => setOpen(false)];
    },
  };
});

jest.mock("../../../../axios/api", () => ({
  api: { systemPortal: { downloadResource: (...args: unknown[]) => mockDownloadResource(...args) } },
}));


jest.mock("./DatasetDeleteResourceDialog/DatasetDeleteResourceDialog", () => () => null);
jest.mock("./DatasetResourceUploadConfirmDialog/DatasetResourceUploadConfirmDialog", () => () => null);

const renderDialog = () => render(<DatasetResourcesDialog study={{ id: "ds-1" } as any} open />);

// File names in table order (first cell of each body row).
const fileNames = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0].textContent);

const clickHeader = (name: string) =>
  fireEvent.click(within(screen.getByRole("columnheader", { name: new RegExp(name) })).getByRole("button"));

const search = (text: string) =>
  fireEvent.change(screen.getByPlaceholderText("DATASET_RESOURCES_DIALOG__SEARCH"), { target: { value: text } });

beforeEach(() => {
  mockResources = RESOURCES;
  mockLoading = false;
  mockDownloadResource.mockReset();
});

describe("DatasetResourcesDialog search and sort", () => {
  it("lists files in the order the backend sends them until a column is sorted", () => {
    renderDialog();
    expect(fileNames()).toEqual(RESOURCES.map((r) => r.name));
  });

  it("filters by file name, ignoring case and surrounding spaces", () => {
    renderDialog();
    search("  FHIR ");
    expect(fileNames()).toEqual(["Transform Fhir patient to omop person.pdf"]);
    search("");
    expect(fileNames()).toHaveLength(RESOURCES.length);
  });

  it("shows a no-match row when the search finds nothing", () => {
    renderDialog();
    search("nothing-like-this");
    expect(screen.getByText("DATASET_RESOURCES_DIALOG__NO_MATCH")).toBeTruthy();
    expect(screen.queryByText("DATASET_RESOURCES_DIALOG__NO_FILE_AVAILABLE")).toBeNull();
  });

  it("keeps the no-file row when there are no files at all", () => {
    mockResources = [];
    renderDialog();
    expect(screen.getByText("DATASET_RESOURCES_DIALOG__NO_FILE_AVAILABLE")).toBeTruthy();
    expect(screen.queryByText("DATASET_RESOURCES_DIALOG__NO_MATCH")).toBeNull();
  });

  it("sorts by file name A–Z, then Z–A, ignoring case and with numbers in order", () => {
    renderDialog();
    clickHeader("DATASET_RESOURCES_DIALOG__FILENAME");
    expect(fileNames()).toEqual([
      "analysis9.md",
      "analysis10.md",
      "concept_mappings.csv",
      "dqd_results.json",
      "Transform Fhir patient to omop person.pdf",
    ]);
    clickHeader("DATASET_RESOURCES_DIALOG__FILENAME");
    expect(fileNames()).toEqual([
      "Transform Fhir patient to omop person.pdf",
      "dqd_results.json",
      "concept_mappings.csv",
      "analysis10.md",
      "analysis9.md",
    ]);
  });

  it("sorts by actual size across units, not as text", () => {
    renderDialog();
    clickHeader("DATASET_RESOURCES_DIALOG__SIZE");
    expect(fileNames()).toEqual([
      "concept_mappings.csv",
      "analysis9.md",
      "analysis10.md",
      "Transform Fhir patient to omop person.pdf",
      "dqd_results.json",
    ]);
    clickHeader("DATASET_RESOURCES_DIALOG__SIZE");
    expect(fileNames()[0]).toBe("dqd_results.json");
  });

  it("starts a newly clicked column in ascending order", () => {
    renderDialog();
    clickHeader("DATASET_RESOURCES_DIALOG__SIZE");
    clickHeader("DATASET_RESOURCES_DIALOG__SIZE");
    clickHeader("DATASET_RESOURCES_DIALOG__FILENAME");
    expect(fileNames()[0]).toBe("analysis9.md");
  });

  it("sorts the search results", () => {
    renderDialog();
    search("analysis");
    clickHeader("DATASET_RESOURCES_DIALOG__SIZE");
    clickHeader("DATASET_RESOURCES_DIALOG__SIZE");
    expect(fileNames()).toEqual(["analysis10.md", "analysis9.md"]);
  });
});

describe("DatasetResourcesDialog states", () => {
  it("shows a spinner inside the dialog while the files load", () => {
    mockLoading = true;
    renderDialog();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows an error banner when a download fails", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockDownloadResource.mockRejectedValue(new Error("network"));
    renderDialog();

    const row = screen.getByRole("row", { name: /dqd_results\.json/ });
    fireEvent.click(within(row).getByRole("button", { name: "DATASET_RESOURCES_DIALOG__DOWNLOAD" }));

    expect(await screen.findByText("DATASET_RESOURCES_DIALOG__ERROR")).toBeTruthy();
    expect(mockDownloadResource).toHaveBeenCalledWith("ds-1", "dqd_results.json");
    consoleError.mockRestore();
  });
});
