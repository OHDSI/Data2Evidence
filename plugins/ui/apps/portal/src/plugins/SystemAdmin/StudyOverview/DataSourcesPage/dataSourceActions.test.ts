import { Study } from "../../../../types";
import { getAllowedDataSourceActions, NO_CDM_ACTIONS } from "./dataSourceActions";

describe("getAllowedDataSourceActions", () => {
  it("limits metadata-only data sources to metadata management actions", () => {
    const dataset = { schemaOption: "no_cdm" } as Study;

    expect(getAllowedDataSourceActions(dataset)).toEqual(NO_CDM_ACTIONS);
    expect(getAllowedDataSourceActions(dataset)).not.toContain("data-quality");
    expect(getAllowedDataSourceActions(dataset)).not.toContain("data-characterization");
  });
});
