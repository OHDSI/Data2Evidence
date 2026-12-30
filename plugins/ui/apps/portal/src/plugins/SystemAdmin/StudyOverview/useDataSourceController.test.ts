import { renderHook } from "@testing-library/react";
import { useDataSourceController } from "./useDataSourceController";

const mockDatasets = [
  { id: "parent", type: "webapi", attributes: [] },
  { id: "mart", type: "webapi_datamart", attributes: [{ attributeId: "source_dataset_id", value: "parent" }] },
];
const mockDatabases: unknown[] = [];

jest.mock("../../../axios/api", () => ({
  api: { strategusAnalysis: { getStrategusStudies: () => Promise.resolve([]) } },
}));
jest.mock("../../../contexts", () => ({
  useTranslation: () => ({ getText: (key: string) => key, i18nKeys: {} }),
  useFeedback: () => ({ setSuccessFeedback: jest.fn() }),
}));
jest.mock("../../../hooks", () => ({
  useDatasets: () => [mockDatasets, false, undefined],
  useDatabases: () => [mockDatabases],
  useDialogHelper: () => [false, jest.fn(), jest.fn()],
}));

describe("useDataSourceController data source grouping", () => {
  it("lists a data mart under its parent data source", () => {
    const { result } = renderHook(() => useDataSourceController());
    const parents = result.current.sourceOmopHanaDatasets;

    expect(parents.map((dataset) => dataset.id)).toEqual(["parent"]);
    expect(parents[0].children?.map((child) => child.id)).toEqual(["mart"]);
  });
});
