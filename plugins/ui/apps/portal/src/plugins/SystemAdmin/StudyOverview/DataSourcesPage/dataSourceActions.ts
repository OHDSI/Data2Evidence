import { ActionSelectorMap } from "../../../../constant";
import { ActionValue, DatasetType, Study } from "../../../../types";
import { DataSourceCategory, getDataSourceCategory } from "../dataSourceCategory";

export const NO_CDM_ACTIONS: ActionValue[] = ["metadata", "permissions", "resources", "manage-metadata", "delete"];

export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] =>
  getDataSourceCategory(dataset) === DataSourceCategory.NO_CDM
    ? NO_CDM_ACTIONS
    : ActionSelectorMap[dataset.type as DatasetType] ?? [];
