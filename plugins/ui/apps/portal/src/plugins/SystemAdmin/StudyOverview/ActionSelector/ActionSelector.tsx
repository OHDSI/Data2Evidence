import React, { FC, useCallback, useMemo } from "react";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import { SelectChangeEvent } from "@mui/material/Select";
import { FormControl } from "@mui/material";
import { Study, DatasetType, ActionValue } from "../../../../types";
import { ActionSelectorMap } from "../../../../constant";
import { SxProps } from "@mui/system";
import { useTranslation, useUser } from "../../../../contexts";

interface ActionSelectorProps {
  dataset: Study;
  isSchemaUpdatable: boolean | undefined;
  handleSourceInformation: (dataset: Study) => void;
  handleCopyStudy: (dataset: Study) => void;
  handleDeleteStudy: (dataset: Study) => void;
  handleMetadata: (dataset: Study) => void;
  handleResources: (dataset: Study) => void;
  handlePermissions: (dataset: Study) => void;
  handleUpdate: (dataset: Study) => void;
  handleRelease: (dataset: Study) => void;
  handleDataQuality: (dataset: Study) => void;
  handleDataCharacterization: (dataset: Study) => void;
  handleCreateCache: (dataset: Study) => void;
  handleSetupSemanticSearch: (dataset: Study) => void;
  handleManageDashboard: (dataset: Study) => void;
  handleTransformToWebApi: (dataset: Study) => void;
  handleRefreshCache: (dataset: Study) => void;
}

interface Action {
  name: string;
  value: string;
}

const styles: SxProps = {
  color: "#000080",
  ".MuiInputLabel-root": {
    color: "#000080",
    "&.MuiInputLabel-shrink, &.Mui-focused": {
      color: "var(--color-neutral)",
    },
  },
  ".MuiInput-input:focus": {
    backgroundColor: "transparent",
    color: "#000080",
  },
  ".MuiInput-root": {
    "&::after, &:hover:not(.Mui-disabled)::before": {
      borderBottom: "2px solid #000080",
    },
  },
  "&.MuiMenuItem-root:hover": {
    backgroundColor: "#ebf2fa",
  },
};

const ActionSelector: FC<ActionSelectorProps> = ({
  dataset,
  isSchemaUpdatable,
  handleSourceInformation,
  handleDeleteStudy,
  handleCopyStudy,
  handleMetadata,
  handleResources,
  handlePermissions,
  handleUpdate,
  handleRelease,
  handleDataQuality,
  handleDataCharacterization,
  handleCreateCache,
  handleSetupSemanticSearch,
  handleManageDashboard,
  handleTransformToWebApi,
  handleRefreshCache,
}) => {
  const { getText, i18nKeys } = useTranslation();
  const { user } = useUser();
  const isUserAdmin = user.isUserAdmin;

  const actionsList: Action[] = useMemo(
    () => [
      { name: getText(i18nKeys.ACTION_SELECTOR__SOURCE_INFORMATION), value: "info" },
      { name: getText(i18nKeys.ACTION_SELECTOR__UPDATE_DATASET), value: "metadata" },
      { name: getText(i18nKeys.ACTION_SELECTOR__CREATE_DATA_MART), value: "version" },
      { name: getText(i18nKeys.ACTION_SELECTOR__PERMISSIONS), value: "permissions" },
      { name: getText(i18nKeys.ACTION_SELECTOR__RESOURCES), value: "resources" },
      { name: getText(i18nKeys.ACTION_SELECTOR__UPDATE_SCHEMA), value: "update" },
      { name: getText(i18nKeys.ACTION_SELECTOR__DELETE_DATASET), value: "delete" },
      { name: getText(i18nKeys.ACTION_SELECTOR__CREATE_RELEASE), value: "release" },
      { name: getText(i18nKeys.ACTION_SELECTOR__RUN_DATA_QUALITY), value: "data-quality" },
      { name: getText(i18nKeys.ACTION_SELECTOR__RUN_DATA_CHARACTERIZATION), value: "data-characterization" },
      { name: getText(i18nKeys.ACTION_SELECTOR__CREATE_CACHE), value: "create-cache" },
      { name: getText(i18nKeys.ACTION_SELECTOR__SETUP_SEMANTIC_SEARCH), value: "setup-semantic-search" },
      { name: getText(i18nKeys.ACTION_SELECTOR__MANAGE_DASHBOARD), value: "manage-dashboard" },
      { name: getText(i18nKeys.ACTION_SELECTOR__TRANSFORM_TO_WEBAPI), value: "transform-to-webapi" },
      { name: getText(i18nKeys.ACTION_SELECTOR__REFRESH_CACHE), value: "refresh-cache" },
    ],
    [getText, i18nKeys]
  );

  const filteredActions: Action[] = useMemo(() => {
    const allowedValues: ActionValue[] = ActionSelectorMap[dataset.type as DatasetType] ?? [];
    return actionsList.filter((action) => allowedValues.includes(action.value as ActionValue));
  }, [dataset.type, actionsList]);

  const handleActionChange = useCallback(
    (event: SelectChangeEvent<string>) => {
      switch (event.target.value) {
        case "info":
          handleSourceInformation(dataset);
          break;
        case "version":
          handleCopyStudy(dataset);
          break;
        case "permissions":
          handlePermissions(dataset);
          break;
        case "metadata":
          handleMetadata(dataset);
          break;
        case "resources":
          handleResources(dataset);
          break;
        case "delete":
          handleDeleteStudy(dataset);
          break;
        case "update":
          handleUpdate(dataset);
          break;
        case "release":
          handleRelease(dataset);
          break;
        case "data-quality":
          handleDataQuality(dataset);
          break;
        case "data-characterization":
          handleDataCharacterization(dataset);
          break;
        case "create-cache":
          handleCreateCache(dataset);
          break;
        case "setup-semantic-search":
          handleSetupSemanticSearch(dataset);
          break;
        case "manage-dashboard":
          handleManageDashboard(dataset);
          break;
        case "transform-to-webapi":
          handleTransformToWebApi(dataset);
          break;
        case "refresh-cache":
          handleRefreshCache(dataset);
          break;
        default:
          break;
      }
    },
    [
      handleDeleteStudy,
      handleCopyStudy,
      handleMetadata,
      handleResources,
      handlePermissions,
      handleUpdate,
      handleRelease,
      handleDataQuality,
      handleDataCharacterization,
      handleCreateCache,
      handleSetupSemanticSearch,
      handleSourceInformation,
      handleManageDashboard,
      handleTransformToWebApi,
      handleRefreshCache,
      dataset,
    ]
  );

  const isDisabled = useCallback(
    (actionVal: string) => {
      if (actionVal !== "update" || isSchemaUpdatable) {
        if (actionVal === "permissions" && !isUserAdmin) {
          return true;
        }
        if (dataset.dialect === "postgres" && actionVal === "release") {
          return true;
        }
        if (actionVal === "create-cache" && dataset.dialect === "hana") {
          return true;
        }
        if (actionVal === "version" && !dataset.schemaName) {
          return true;
        }
        if (actionVal === "refresh-cache" && (!dataset.schemaName || dataset.dialect === "hana")) {
          return true;
        }
        return false;
      }
      return true;
    },
    [isSchemaUpdatable, isUserAdmin, dataset]
  );

  return (
    <FormControl sx={styles}>
      <Select value="" onChange={handleActionChange} displayEmpty sx={styles}>
        <MenuItem value="" sx={styles} disableRipple>
          {getText(i18nKeys.ACTION_SELECTOR__SELECT_ACTION)}
        </MenuItem>
        {filteredActions.map((action: Action) => (
          <MenuItem
            value={action.value}
            key={action.value}
            sx={styles}
            disableRipple
            disabled={isDisabled(action.value)}
          >
            {action.name}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
};

export default ActionSelector;
