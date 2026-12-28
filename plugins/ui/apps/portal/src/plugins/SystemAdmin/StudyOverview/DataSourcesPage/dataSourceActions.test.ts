import { Study } from "../../../../types";
import { getAllowedDataSourceActions, NO_CDM_ACTIONS } from "./dataSourceActions";

describe("getAllowedDataSourceActions", () => {
  it("gives No CDM data sources the designed actions, in menu order", () => {
    const dataset = { schemaOption: "no_cdm" } as Study;

    expect(getAllowedDataSourceActions(dataset)).toEqual(NO_CDM_ACTIONS);
    expect(NO_CDM_ACTIONS).toEqual([
      "upload-data-quality",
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

  it.each(["omop", "hana__omop", "hana__non_omop", "webapi", "source", "fhir", "non_omop", "study", "strategus_analysis", "i2b2"])(
    "offers no upload for %s",
    (type) => {
      expect(getAllowedDataSourceActions({ type } as Study)).not.toContain("upload-data-quality");
    }
  );
});
