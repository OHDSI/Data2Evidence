import { Study } from "../../../../types";
import { getAllowedDataSourceActions, NO_CDM_ACTIONS } from "./dataSourceActions";

describe("getAllowedDataSourceActions", () => {
  it("gives No CDM data sources the designed actions, in menu order", () => {
    const dataset = { schemaOption: "no_cdm" } as Study;

    expect(getAllowedDataSourceActions(dataset)).toEqual(NO_CDM_ACTIONS);
    expect(NO_CDM_ACTIONS).toEqual([
      "upload-data-quality",
      "upload-data-characterization",
      "metadata",
      "info",
      "permissions",
      "resources",
      "manage-dashboard",
      "delete",
    ]);
    expect(getAllowedDataSourceActions(dataset)).not.toContain("data-quality");
    expect(getAllowedDataSourceActions(dataset)).not.toContain("data-characterization");
  });

  it.each(["hana__omop", "webapi"])("adds the upload where %s can run data quality", (type) => {
    expect(getAllowedDataSourceActions({ type } as Study)).toEqual(expect.arrayContaining(["data-quality", "upload-data-quality"]));
  });

  it("adds only the upload for hana__non_omop, whose results Atlas shows", () => {
    const actions = getAllowedDataSourceActions({ type: "hana__non_omop" } as Study);
    expect(actions).toContain("upload-data-quality");
    expect(actions).not.toContain("data-quality");
  });

  it.each(["omop", "source", "fhir", "non_omop", "study", "strategus_analysis", "i2b2"])("offers no upload for %s", (type) => {
    expect(getAllowedDataSourceActions({ type } as Study)).not.toContain("upload-data-quality");
  });

  it("adds the characterization upload only where Atlas shows the results", () => {
    expect(getAllowedDataSourceActions({ type: "webapi" } as Study)).toContain("upload-data-characterization");
    expect(getAllowedDataSourceActions({ type: "omop" } as Study)).not.toContain("upload-data-characterization");
    expect(getAllowedDataSourceActions({ type: "hana__omop" } as Study)).toContain("upload-data-characterization");
    expect(getAllowedDataSourceActions({ type: "hana__non_omop" } as Study)).toContain("upload-data-characterization");
  });
});
