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

// Data quality results are uploaded for No CDM only; CDM data sources run data quality.
export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] =>
  isNoCdmDataSource(dataset) ? NO_CDM_ACTIONS : ActionSelectorMap[dataset.type as DatasetType] ?? [];
