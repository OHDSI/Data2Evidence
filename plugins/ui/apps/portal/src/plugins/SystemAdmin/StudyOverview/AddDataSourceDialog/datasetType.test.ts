import { filterCreatableDataModels, isWebApiManagedDataset, parseDatamodelOption } from "./datasetType";
import { CacheDatasetType, SourceDatasetType } from "../../../../types";

describe("parseDatamodelOption", () => {
  it("splits a data model option into data model and plugin", () => {
    expect(parseDatamodelOption("v1.8.1 [i2b2_plugin]")).toEqual({
      dataModel: "v1.8.1",
      plugin: "i2b2_plugin",
    });
    expect(parseDatamodelOption("omop5.4 [omop_cdm_plugin]")).toEqual({
      dataModel: "omop5.4",
      plugin: "omop_cdm_plugin",
    });
  });
});

describe("isWebApiManagedDataset", () => {
  it("is true for Postgres datasets", () => {
    expect(isWebApiManagedDataset("postgres", SourceDatasetType.SOURCE)).toBe(true);
  });

  it("is true for OMOP HANA datasets", () => {
    expect(isWebApiManagedDataset("hana", CacheDatasetType.OMOP)).toBe(true);
  });

  it("is false for non-OMOP or untyped HANA datasets and for FHIR", () => {
    expect(isWebApiManagedDataset("hana", CacheDatasetType.NON_OMOP)).toBe(false);
    expect(isWebApiManagedDataset("hana", "")).toBe(false);
    expect(isWebApiManagedDataset("", SourceDatasetType.FHIR)).toBe(false);
  });
});

describe("filterCreatableDataModels", () => {
  const options = [
    "omop5-4 [omop_cdm_plugin]",
    "v1.8.1 [i2b2_plugin]",
    "waveform [data_management_plugin]",
    "medical-imaging [data_management_plugin]",
    "custom [custom-flow]",
  ];

  it("offers only OMOP models for WebAPI-managed datasets", () => {
    expect(filterCreatableDataModels(options, true)).toEqual(["omop5-4 [omop_cdm_plugin]"]);
  });

  it("offers every model except i2b2 otherwise", () => {
    expect(filterCreatableDataModels(options, false)).toEqual([
      "omop5-4 [omop_cdm_plugin]",
      "waveform [data_management_plugin]",
      "medical-imaging [data_management_plugin]",
      "custom [custom-flow]",
    ]);
  });

  describe("by database", () => {
    const all = [
      "omop5-4 [omop_cdm_plugin]",
      "omop5-4 [hana_load_plugin]",
      "omop5-4 [data_management_plugin]",
      "waveform [data_management_plugin]",
      "custom [custom-flow]",
    ];

    it("offers no HANA-only models for Postgres", () => {
      expect(filterCreatableDataModels(all, true, "postgres")).toEqual([
        "omop5-4 [omop_cdm_plugin]",
        "omop5-4 [data_management_plugin]",
      ]);
    });

    it("offers only HANA-capable models for HANA", () => {
      expect(filterCreatableDataModels(all, true, "hana")).toEqual([
        "omop5-4 [hana_load_plugin]",
        "omop5-4 [data_management_plugin]",
      ]);
      expect(filterCreatableDataModels(all, false, "hana")).toEqual([
        "omop5-4 [hana_load_plugin]",
        "omop5-4 [data_management_plugin]",
        "waveform [data_management_plugin]",
        "custom [custom-flow]",
      ]);
    });

    it("offers only omop_cdm_plugin models for other databases", () => {
      expect(filterCreatableDataModels(all, true, "databricks")).toEqual(["omop5-4 [omop_cdm_plugin]"]);
    });
  });
});
