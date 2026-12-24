import React from "react";
import { render, screen } from "@testing-library/react";
import ResultsDialog from "./ResultsDialog";
import { HistoryJob } from "../types";

jest.mock("@portal/components", () => ({ Dialog: ({ title }: { title: string }) => <h1>{title}</h1> }));
jest.mock("../../../../components/DQD/types", () => ({ DQD_RUN_TYPES: {} }));
jest.mock("../../../../components/DQD/DataCharacterizationReports/DataCharacterizationReports", () => () => null);
jest.mock("../../../../components/DQD/DQDCombinedResults/DQDCombinedResults", () => () => null);
jest.mock("../../../../contexts", () => ({
  useTranslation: () => ({ getText: (_: string, values: string[]) => values.join(" "), i18nKeys: {} }),
}));

const showDialog = (schemaName?: string) =>
  render(<ResultsDialog open job={{ schemaName, datasetId: "ds-1", createdAt: "today", type: "" } as HistoryJob} />);

test("the title names the schema of a run", () => {
  showDialog("demo_cdm");
  expect(screen.getByText("demo_cdm today")).toBeTruthy();
});

test("the title names the dataset of an upload, which has no schema", () => {
  showDialog();
  expect(screen.getByText("ds-1 today")).toBeTruthy();
});
