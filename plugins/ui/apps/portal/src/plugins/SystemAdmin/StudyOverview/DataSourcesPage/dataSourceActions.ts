import { ActionSelectorMap } from "../../../../constant";
import { ActionValue, DatasetType, Study } from "../../../../types";

export const NO_CDM_ACTIONS: ActionValue[] = ["metadata", "permissions", "resources", "manage-metadata", "delete"];

export const getAllowedDataSourceActions = (dataset: Study): ActionValue[] =>
  dataset.schemaOption === "no_cdm" ? NO_CDM_ACTIONS : ActionSelectorMap[dataset.type as DatasetType] ?? [];
