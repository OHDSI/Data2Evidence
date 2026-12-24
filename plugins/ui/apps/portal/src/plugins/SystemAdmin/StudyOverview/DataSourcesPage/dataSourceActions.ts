import { ActionSelectorMap } from "../../../../constant";
import { ActionValue, DatasetType, Study } from "../../../../types";
import { DataSourceCategory, getDataSourceCategory } from "../dataSourceCategory";

// In menu order, as designed for the No CDM tab.
export const NO_CDM_ACTIONS: ActionValue[] = [
  "upload-data-quality",
  "metadata",
  "info",
  "permissions",
  "resources",
  "manage-dashboard",
  "delete",
];

export const isNoCdmDataSource = (dataset: Study): boolean =>
  getDataSourceCategory(dataset) === DataSourceCategory.NO_CDM;

// hana__non_omop can't run data quality, but Atlas shows its uploaded results.
const UPLOAD_ONLY_TYPES: string[] = ["hana__non_omop"];

// Results can be uploaded where data quality can run, and where Atlas can show them.
export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] => {
  if (isNoCdmDataSource(dataset)) return NO_CDM_ACTIONS;
  const actions = ActionSelectorMap[dataset.type as DatasetType] ?? [];
  const canUpload = actions.includes("data-quality") || UPLOAD_ONLY_TYPES.includes(dataset.type ?? "");
  return canUpload ? [...actions, "upload-data-quality"] : actions;
};
