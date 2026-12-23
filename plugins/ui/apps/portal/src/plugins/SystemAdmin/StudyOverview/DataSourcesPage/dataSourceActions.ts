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

// A CDM data source that can run data quality can also have results uploaded.
export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] => {
  if (isNoCdmDataSource(dataset)) return NO_CDM_ACTIONS;
  const actions = ActionSelectorMap[dataset.type as DatasetType] ?? [];
  return actions.includes("data-quality") ? [...actions, "upload-data-quality"] : actions;
};
