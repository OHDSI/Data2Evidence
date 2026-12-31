import {
  ActionSelectorMap,
  DatasetMap,
  InformationPageMap,
  ResearcherFeatureMap,
  I2B2_PLUGIN,
} from "./constant";

describe("i2b2 dataset type maps", () => {
  it("exposes the i2b2 plugin identifier", () => {
    expect(I2B2_PLUGIN).toBe("i2b2_plugin");
  });

  it("i2b2 action menu excludes create-cache and transform-to-webapi", () => {
    const actions = ActionSelectorMap["i2b2"];
    expect(actions).toEqual(["metadata", "manage-metadata", "permissions", "resources", "delete"]);
    expect(actions).not.toContain("create-cache");
    expect(actions).not.toContain("transform-to-webapi");
  });

  it("i2b2 has an information page and researcher features", () => {
    expect(InformationPageMap["i2b2"]).toEqual(["info"]);
    expect(ResearcherFeatureMap["i2b2"]).toEqual(["Cohorts", "Notebooks"]);
  });
});

describe("hana__omop dataset type maps", () => {
  it("offers transform-to-webapi on OMOP HANA datasets only", () => {
    expect(ActionSelectorMap["hana__omop"]).toContain("transform-to-webapi");
    expect(ActionSelectorMap["hana__non_omop"]).not.toContain("transform-to-webapi");
  });
});

describe("webapi dataset type maps", () => {
  it("offers create data mart on webapi datasets", () => {
    expect(ActionSelectorMap["webapi"]).toContain("version");
  });

  it("only lists webapi_datamart as the data mart type of a webapi parent", () => {
    expect(DatasetMap["webapi"]).toEqual(["webapi_datamart"]);
  });
});

describe("webapi_datamart dataset type maps", () => {
  it("offers the same actions, info tabs and researcher features as omop", () => {
    expect(ActionSelectorMap["webapi_datamart"]).toEqual(ActionSelectorMap["omop"]);
    expect(InformationPageMap["webapi_datamart"]).toEqual(InformationPageMap["omop"]);
    expect(ResearcherFeatureMap["webapi_datamart"]).toEqual(ResearcherFeatureMap["omop"]);
  });
});
