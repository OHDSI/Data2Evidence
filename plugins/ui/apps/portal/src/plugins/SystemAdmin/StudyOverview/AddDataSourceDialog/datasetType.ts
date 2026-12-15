import { I2B2_PLUGIN } from "../../../../constant";
import { CacheDatasetType, SourceDatasetType } from "../../../../types";

// Data model dropdown options look like "v1.8.1 [i2b2_plugin]".
export const parseDatamodelOption = (dataModelOption: string): { dataModel: string; plugin: string } => {
  const parsed = dataModelOption.replace(/[[\]]/g, "").split(" ");
  return { dataModel: parsed[0] ?? "", plugin: parsed[1] ?? "" };
};

// New Postgres datasets and OMOP HANA datasets are WebAPI-managed; non-OMOP HANA
// and FHIR keep their own dataset types. For HANA, `type` is the OMOP/Other
// selection made in the dialog.
export const isWebApiManagedDataset = (dialect: string, type: string): boolean => {
  if (type === SourceDatasetType.FHIR) return false;
  if (dialect === "hana") return type === CacheDatasetType.OMOP;
  return true;
};

// WebAPI-managed datasets require OMOP, so only OMOP models are offered for them.
// i2b2 can no longer be created.
export const filterCreatableDataModels = (dataModelOptions: string[], webApiManaged: boolean): string[] =>
  dataModelOptions.filter(
    (option) =>
      parseDatamodelOption(option).plugin !== I2B2_PLUGIN &&
      (!webApiManaged || option.toLowerCase().startsWith("omop"))
  );
