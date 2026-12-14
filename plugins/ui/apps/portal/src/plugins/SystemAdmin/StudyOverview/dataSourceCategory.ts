import { Study } from "../../../types";

// The three data source categories of the Data sources page and the Add data source dialog.
export const DataSourceCategory = {
  OMOP: "omop",
  FHIR: "fhir",
  NO_CDM: "no_cdm",
} as const;

export type DataSourceCategory = (typeof DataSourceCategory)[keyof typeof DataSourceCategory];

// The schemaOption a new data source of each category is created with. OMOP starts on
// "Create new schema"; the dialog switches it to existing_cdm when the user picks that.
export const DEFAULT_SCHEMA_OPTION: Record<DataSourceCategory, string> = {
  [DataSourceCategory.OMOP]: "create_cdm",
  [DataSourceCategory.FHIR]: "fhir",
  [DataSourceCategory.NO_CDM]: "no_cdm",
};

// No CDM is known only from schemaOption, since such a data source has no type. FHIR also
// keeps the older type rule (fhir / non_omop), because rows saved before schemaOption
// existed were backfilled as existing_cdm and must stay in the FHIR tab.
export const getDataSourceCategory = (dataset: Partial<Pick<Study, "schemaOption" | "type">>): DataSourceCategory => {
  if (dataset.schemaOption === DataSourceCategory.NO_CDM) return DataSourceCategory.NO_CDM;

  const type = dataset.type?.toLowerCase();
  if (dataset.schemaOption === DataSourceCategory.FHIR || type === "fhir" || type === "non_omop") {
    return DataSourceCategory.FHIR;
  }
  return DataSourceCategory.OMOP;
};
