import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { DataSourceRowMenu } from "./DataSourceRowMenu";

const mockUser = { isUserAdmin: true, isSystemAdmin: true };
jest.mock("../../../../contexts", () => ({
  useUser: () => ({ user: mockUser }),
  useTranslation: () => ({
    getText: (key: string) => key,
    i18nKeys: new Proxy({}, { get: (_, prop) => prop }),
  }),
}));
jest.mock("../../../../constant", () => ({
  ActionSelectorMap: { webapi: ["metadata", "delete", "data-quality"], study: ["metadata", "delete"] },
}));
jest.mock(
  "ui-react",
  () => ({
    Menu: ({ items, onSelect }: any) =>
      items.map((item: any) =>
        item.divider ? null : (
          <button key={item.value} data-value={item.value} data-danger={item.danger} onClick={() => onSelect(item.value)}>
            {item.label}
          </button>
        )
      ),
    IconButton: () => null,
  }),
  { virtual: true }
);
jest.mock("./DataCharacterizationImportDialog", () => ({ files }: any) => (
  <div data-testid="dc-dialog">{files.map((file: File) => file.name).join()}</div>
));
jest.mock("./DataQualityImportDialog", () => ({ file }: any) => <div data-testid="dqd-dialog">{file.name}</div>);

const ctrl = {
  checkIfStudyIsUpdatable: () => false,
  handleSourceInformation: jest.fn(),
  handleManageDashboard: jest.fn(),
} as any;
const show = (dataset: object) => render(<DataSourceRowMenu dataset={dataset as any} ctrl={ctrl} />);
const values = () => screen.getAllByRole("button").map((b) => b.getAttribute("data-value"));

afterEach(() => {
  mockUser.isSystemAdmin = true;
});

it("shows the No CDM actions in the designed order and labels, upload first", () => {
  show({ id: "d1", schemaOption: "no_cdm" });
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "ACTION_SELECTOR__UPLOAD_DATA_QUALITY",
    "ACTION_SELECTOR__UPLOAD_DATA_CHARACTERIZATION",
    "STUDY_OVERVIEW__NO_CDM_UPDATE_DATA_SOURCE",
    "STUDY_OVERVIEW__NO_CDM_VIEW_SOURCE_INFO",
    "ACTION_SELECTOR__PERMISSIONS",
    "STUDY_OVERVIEW__NO_CDM_VIEW_RESOURCES",
    "ACTION_SELECTOR__MANAGE_DASHBOARD",
    "ACTION_SELECTOR__DELETE_DATASET",
  ]);
  expect(screen.getByText("ACTION_SELECTOR__DELETE_DATASET").dataset.danger).toBe("true");
});

it("puts the uploads right after Run data quality for a CDM data source", () => {
  show({ id: "d1", type: "webapi" });
  expect(values()).toEqual(["data-quality", "upload-data-quality", "upload-data-characterization", "metadata", "delete"]);
});

it("offers no upload on types Atlas doesn't list", () => {
  show({ id: "d1", type: "study" });
  expect(values()).not.toContain("upload-data-quality");
});

it("hides the upload from users who aren't system admins", () => {
  mockUser.isSystemAdmin = false;
  show({ id: "d1", schemaOption: "no_cdm" });
  expect(values()).not.toContain("upload-data-quality");
  expect(values()).not.toContain("upload-data-characterization");
  expect(values()[0]).toBe("metadata");
});

it("opens a JSON file picker, then the import dialog with the chosen file", () => {
  show({ id: "d1", schemaOption: "no_cdm" });
  const picker = screen.getByTestId("dqd-import-file-picker") as HTMLInputElement;
  expect(picker.accept).toBe(".json,application/json");
  const click = jest.spyOn(picker, "click");
  fireEvent.click(screen.getByText("ACTION_SELECTOR__UPLOAD_DATA_QUALITY"));
  expect(click).toHaveBeenCalledTimes(1);
  fireEvent.change(picker, { target: { files: [new File(["{}"], "dqd_results.json")] } });
  expect(screen.getByTestId("dqd-dialog").textContent).toBe("dqd_results.json");
});

it("opens a ZIP and CSV picker for several files, then the characterization import dialog", () => {
  show({ id: "d1", schemaOption: "no_cdm" });
  const picker = screen.getByTestId("dc-import-file-picker") as HTMLInputElement;
  expect([picker.accept, picker.multiple]).toEqual([".zip,.csv", true]);
  const click = jest.spyOn(picker, "click");
  fireEvent.click(screen.getByText("ACTION_SELECTOR__UPLOAD_DATA_CHARACTERIZATION"));
  expect(click).toHaveBeenCalledTimes(1);
  fireEvent.change(picker, { target: { files: [new File(["a"], "a.csv"), new File(["b"], "b.csv")] } });
  expect(screen.getByTestId("dc-dialog").textContent).toBe("a.csv,b.csv");
});

it("opens source info and the dashboard manager for a No CDM data source", () => {
  const dataset = { id: "d1", schemaOption: "no_cdm" };
  show(dataset);
  fireEvent.click(screen.getByText("STUDY_OVERVIEW__NO_CDM_VIEW_SOURCE_INFO"));
  fireEvent.click(screen.getByText("ACTION_SELECTOR__MANAGE_DASHBOARD"));
  expect(ctrl.handleSourceInformation).toHaveBeenCalledWith(dataset);
  expect(ctrl.handleManageDashboard).toHaveBeenCalledWith(dataset);
});
