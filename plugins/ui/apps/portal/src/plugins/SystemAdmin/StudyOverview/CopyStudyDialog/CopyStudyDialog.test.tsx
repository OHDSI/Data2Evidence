import React from "react";
import { render, screen } from "@testing-library/react";
import CopyStudyDialog from "./CopyStudyDialog";

jest.mock("../../../../contexts", () => ({
  useTranslation: () => ({
    getText: (key: string) => key,
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
  }),
}));
jest.mock("../../../../hooks", () => ({ usePaConfigs: () => [[]] }));
jest.mock("../../../../axios/gateway", () => ({
  Gateway: jest.fn().mockImplementation(() => ({
    getCdmSchemaSnapshotMetadata: jest.fn().mockResolvedValue({ schemaTablesMetadata: [] }),
    getAllCohorts: jest.fn().mockResolvedValue({ data: [] }),
  })),
}));
jest.mock("../../../../webcomponents/webComponentWrapper", () => ({
  __esModule: true,
  default: (c: any) => c,
}));
jest.mock("./CopyStudyDialog.scss", () => ({}), { virtual: true });
jest.mock("@portal/components", () => {
  const R = require("react");
  return {
    Button: (p: any) => R.createElement("button", null, p.text),
    InputLabel: (p: any) => R.createElement("label", null, p.children),
    Dialog: (p: any) => R.createElement("div", null, p.children),
    Checkbox: (p: any) => R.createElement("span", null, p.label),
  };
});
jest.mock("../FlowRunNotificationDialog/FlowRunNotificationDialog", () => ({ __esModule: true, default: () => null }));

const renderDialog = (type: string) =>
  render(
    <CopyStudyDialog
      study={{ id: "d1", type, dataModel: "omop5-4" } as any}
      open
      loading={false}
      setLoading={jest.fn()}
    />
  );

describe("CopyStudyDialog filters", () => {
  it("shows the table, cohort and date filters for a webapi parent", () => {
    renderDialog("webapi");
    expect(screen.getByText("COPY_STUDY_DIALOG__TABLE_FILTER")).toBeTruthy();
    expect(screen.getByText("COPY_STUDY_DIALOG__COHORT_FILTER")).toBeTruthy();
    expect(screen.getByText("COPY_STUDY_DIALOG__DATE_FILTER")).toBeTruthy();
  });

  it("keeps all three filters for a source parent", () => {
    renderDialog("source");
    expect(screen.getByText("COPY_STUDY_DIALOG__TABLE_FILTER")).toBeTruthy();
    expect(screen.getByText("COPY_STUDY_DIALOG__COHORT_FILTER")).toBeTruthy();
    expect(screen.getByText("COPY_STUDY_DIALOG__DATE_FILTER")).toBeTruthy();
  });
});
