import { DataSourceCategory, getDataSourceCategory } from "./dataSourceCategory";

describe("getDataSourceCategory", () => {
  it("is No CDM when schemaOption is no_cdm, whatever the type", () => {
    expect(getDataSourceCategory({ schemaOption: "no_cdm" })).toBe(DataSourceCategory.NO_CDM);
    expect(getDataSourceCategory({ schemaOption: "no_cdm", type: "source" })).toBe(DataSourceCategory.NO_CDM);
  });

  it("is FHIR for a fhir schemaOption or a fhir / non_omop type", () => {
    expect(getDataSourceCategory({ schemaOption: "fhir" })).toBe(DataSourceCategory.FHIR);
    expect(getDataSourceCategory({ schemaOption: "existing_cdm", type: "FHIR" })).toBe(DataSourceCategory.FHIR);
    expect(getDataSourceCategory({ schemaOption: "existing_cdm", type: "non_omop" })).toBe(DataSourceCategory.FHIR);
  });

  it("is OMOP for every other CDM data source", () => {
    expect(getDataSourceCategory({ schemaOption: "create_cdm", type: "webapi" })).toBe(DataSourceCategory.OMOP);
    expect(getDataSourceCategory({ schemaOption: "existing_cdm", type: "hana__omop" })).toBe(DataSourceCategory.OMOP);
    expect(getDataSourceCategory({ schemaOption: "create_cdm" })).toBe(DataSourceCategory.OMOP);
  });
});
