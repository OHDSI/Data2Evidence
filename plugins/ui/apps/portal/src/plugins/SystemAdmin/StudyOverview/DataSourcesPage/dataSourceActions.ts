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

// Only types Atlas lists can show an uploaded result; omop (source + cache) is not one of them.
const UPLOAD_TYPES: string[] = ["webapi", "hana__omop", "hana__non_omop"];

const DC_UPLOAD_TYPES: string[] = ["webapi", "hana__omop"];

export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] => {
  if (isNoCdmDataSource(dataset)) return NO_CDM_ACTIONS;
  const actions = ActionSelectorMap[dataset.type as DatasetType] ?? [];
  return [
    ...actions,
    ...(UPLOAD_TYPES.includes(dataset.type ?? "") ? (["upload-data-quality"] as const) : []),
    ...(DC_UPLOAD_TYPES.includes(dataset.type ?? "") ? (["upload-data-characterization"] as const) : []),
  ];
};
