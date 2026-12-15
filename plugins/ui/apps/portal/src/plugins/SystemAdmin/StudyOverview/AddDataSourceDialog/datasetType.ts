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

// The databases each data model plugin can create tables in. Plugins not listed here
// are offered for every database.
const PLUGIN_DIALECTS: Record<string, (dialect: string) => boolean> = {
  hana_load_plugin: (dialect) => dialect === "hana",
  omop_cdm_plugin: (dialect) => dialect !== "hana",
  data_management_plugin: (dialect) => dialect === "hana" || dialect === "postgres",
};

// WebAPI-managed datasets require OMOP, so only OMOP models are offered for them.
// i2b2 can no longer be created. Once a database is chosen, only the models whose
// plugin supports its dialect are offered.
export const filterCreatableDataModels = (dataModelOptions: string[], webApiManaged: boolean, dialect = ""): string[] =>
  dataModelOptions.filter((option) => {
    const { plugin } = parseDatamodelOption(option);
    const supportsDialect = PLUGIN_DIALECTS[plugin];
    return (
      plugin !== I2B2_PLUGIN &&
      (!webApiManaged || option.toLowerCase().startsWith("omop")) &&
      (!dialect || !supportsDialect || supportsDialect(dialect))
    );
  });
