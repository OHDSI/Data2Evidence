import { ActionSelectorMap } from "../../../../constant";
import { ActionValue, DatasetType, Study } from "../../../../types";
import { DataSourceCategory, getDataSourceCategory } from "../dataSourceCategory";

// In menu order, as designed for the No CDM tab.
export const NO_CDM_ACTIONS: ActionValue[] = [
  "upload-data-quality",
  "upload-data-characterization",
  "metadata",
  "info",
  "permissions",
  "resources",
  "manage-dashboard",
  "delete",
];

export const isNoCdmDataSource = (dataset: Study): boolean =>
  getDataSourceCategory(dataset) === DataSourceCategory.NO_CDM;

// A CDM data source that can run data quality can also have its results uploaded.
export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] => {
  if (isNoCdmDataSource(dataset)) return NO_CDM_ACTIONS;
  const actions = ActionSelectorMap[dataset.type as DatasetType] ?? [];
  return [
    ...actions,
    ...(actions.includes("data-quality") ? (["upload-data-quality"] as const) : []),
    // Atlas shows data characterization only for this type.
    ...(dataset.type === "webapi" ? (["upload-data-characterization"] as const) : []),
  ];
};
