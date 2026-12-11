import React, { ChangeEvent, FC, FormEvent, useCallback, useState, useEffect } from "react";
import Divider from "@mui/material/Divider";
import TextField from "@mui/material/TextField";
import dayjs from "dayjs";
import { Button, Dialog, Checkbox, InputLabel } from "@portal/components";
import FlowRunNotificationDialog from "../FlowRunNotificationDialog/FlowRunNotificationDialog";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import { SxProps } from "@mui/system";
import FormControl from "@mui/material/FormControl";
import MenuItem from "@mui/material/MenuItem";
import {
  CopyStudyInput,
  CopyStudyColumnMetadata,
  CopyStudyTableMetadata,
  SnapshotCopyConfig,
  Study,
  UsefulEvent,
  Feedback,
  CohortMapping,
  CloseDialogType,
  SourceDatasetType,
  WebApiDatasetType,
  CacheDatasetType,
} from "../../../../types";
import webComponentWrapper from "../../../../webcomponents/webComponentWrapper";
import "./CopyStudyDialog.scss";
import { Gateway } from "../../../../axios/gateway";
import CohortFilter from "./CohortFilter/CohortFilter";
import SchemaFilter from "./SchemaFilter/SchemaFilter";
import { usePaConfigs } from "../../../../hooks";
import { useTranslation } from "../../../../contexts";
import { DatasetMap } from "../../../../constant";
interface CopyStudyDialogProps {
  study: Study | undefined;
  open: boolean;
  onClose?: (type: CloseDialogType) => void;
  loading: boolean;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
}

interface FormData {
  name: string;
  date: string;
  snapshotLocation: string;
  copyStudySchemaMetadata: Array<CopyStudyTableMetadata>;
  cohortDefinitionId: string;
  type: CacheDatasetType;
  paConfigId: string;
}

interface RootFilterSelection {
  isDateFilterSelected: boolean;
  isCohortFilterSelected: boolean;
  isTableFilterSelected: boolean;
}

const styles: SxProps = {
  color: "#000080",
  "&::after, &:hover:not(.Mui-disabled)::before": {
    borderBottom: "2px solid #000080",
  },
  ".MuiInputLabel-root": {
    color: "#000080",
    "&.MuiInputLabel-shrink, &.Mui-focused": {
      color: "var(--color-neutral)",
    },
  },
  ".MuiInput-input:focus": {
    backgroundColor: "transparent",
  },
  "&.MuiMenuItem-root:hover": {
    backgroundColor: "#ebf2fa",
  },
};

const CopyStudyDialog: FC<CopyStudyDialogProps> = ({ study, open, onClose, loading, setLoading }) => {
  const { getText, i18nKeys } = useTranslation();
  const [paConfigs] = usePaConfigs();
  const [rootFilterCheckbox, setRootFilterCheckbox] = useState<RootFilterSelection>({
    isDateFilterSelected: false,
    isCohortFilterSelected: false,
    isTableFilterSelected: false,
  });
  const [cohortDefinitionList, setCohortDefinitionList] = useState<CohortMapping[]>([]);
  const [cohortDefinitionFetchError, setCohortDefinitionFetchError] = useState("");
  const [isFetchingCohortDefinition, setIsFetchingCohortDefinition] = useState(true);
  const [copyStudyMetadataFetchError, setCopyStudyMetadataFetchError] = useState("");
  const [isFetchingcopyStudyMetadata, setIsFetchingcopyStudyMetadata] = useState(true);
  const [formData, setFormData] = useState<FormData>({
    name: "",
    date: dayjs().format("YYYY-MM-DD"),
    snapshotLocation: "",
    copyStudySchemaMetadata: [],
    cohortDefinitionId: "",
    type: study?.type === SourceDatasetType.FHIR ? CacheDatasetType.NON_OMOP : CacheDatasetType.OMOP,
    paConfigId: "",
  });

  const fetchCopyStudyMetadata = useCallback(async () => {
    setIsFetchingcopyStudyMetadata(true);
    if (!study?.id) return;

    const gatewayAPI = new Gateway();

    try {
      // Get study metadata
      let result = await gatewayAPI.getCdmSchemaSnapshotMetadata(study.id);

      // Sort table names by alphabetical order
      result.schemaTablesMetadata = result.schemaTablesMetadata.sort(
        (a: CopyStudyTableMetadata, b: CopyStudyTableMetadata) => (a.tableName > b.tableName ? 1 : -1)
      );

      // Sort columns in tables based on selectability, e.g only those columns that can be selected are at the top and those columns e.g(PK, FK, NON_NULLABLE) are at the bottom
      result.schemaTablesMetadata = result.schemaTablesMetadata.map((tableMetadata: CopyStudyTableMetadata) => ({
        ...tableMetadata,
        tableColumnsMetadata: tableMetadata.tableColumnsMetadata
          .sort((a: CopyStudyColumnMetadata, b: CopyStudyColumnMetadata) =>
            (!a.isNullable || a.isPrimaryKey || a.isForeignKey) < (!b.isNullable || b.isPrimaryKey || b.isForeignKey)
              ? 1
              : -1
          )
          .reverse(),
      }));

      // create copystudyconfig object for tracking table and column checkbox selection
      result = result.schemaTablesMetadata.map((tableMetadata: any) => ({
        ...tableMetadata,
        tableColumnsMetadata: tableMetadata.tableColumnsMetadata.map((columnMetadata: any) => ({
          ...columnMetadata,
          isSelected: true,
        })),
        isSelected: true,
      }));
      setCopyStudyMetadataFetchError("");
      setFormData((prevState) => ({ ...prevState, copyStudySchemaMetadata: result }));
    } catch (err: any) {
      setCopyStudyMetadataFetchError(getText(i18nKeys.COPY_STUDY_DIALOG__METADATA_FETCH_ERROR));
    } finally {
      setIsFetchingcopyStudyMetadata(false);
    }
  }, [study, getText]);

  const fetchCohortDefinitionList = useCallback(async () => {
    setIsFetchingCohortDefinition(true);
    if (!study?.id) return;

    const gatewayAPI = new Gateway();
    try {
      // Get cohort definition list
      const result = await gatewayAPI.getAllCohorts(study.id);
      setCohortDefinitionFetchError("");
      setCohortDefinitionList(result.data);
    } catch (err) {
      setCohortDefinitionFetchError(getText(i18nKeys.COPY_STUDY_DIALOG__DEFINITION_FETCH_ERROR));
    } finally {
      setIsFetchingCohortDefinition(false);
    }
  }, [study, getText]);

  useEffect(() => {
    // Only fetch metadata and cohort list for non-FHIR datasets
    if (study?.type !== SourceDatasetType.FHIR) {
      fetchCopyStudyMetadata();
      fetchCohortDefinitionList();
    } else {
      setIsFetchingcopyStudyMetadata(false);
      setIsFetchingCohortDefinition(false);
    }
  }, [fetchCopyStudyMetadata, fetchCohortDefinitionList, study]);

  // Patient and date filters are not supported for WebAPI data marts.
  const isWebApiParent = study?.type === WebApiDatasetType.WEBAPI;

  const [feedback, setFeedback] = useState<Feedback>({});
  const [flowRunId, setFlowRunId] = useState<string | null>(null);
  const [createdDatasetName, setCreatedDatasetName] = useState<string>("");

  const handleClose = useCallback(
    (type: CloseDialogType) => {
      setFeedback({});
      setFlowRunId(null);
      setCreatedDatasetName("");
      typeof onClose === "function" && onClose(type);
    },
    [onClose]
  );

  const nameRef = webComponentWrapper({
    handleInput: (event: UsefulEvent) => {
      event.preventDefault();
      setFormData({ ...formData, name: event.target.value });
    },
  });

  const handleRootFilterCheckboxChange = (event: ChangeEvent<HTMLInputElement>) => {
    setRootFilterCheckbox((prevState) => ({ ...prevState, [event.target.id]: event.target.checked }));
  };

  const handleTimestampChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      event.preventDefault();
      setFormData({ ...formData, date: event.target?.value || "" });
    },
    [formData]
  );

  const handleCopyStudy = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!study?.id) return;

      const isFhirDataset = study.type === SourceDatasetType.FHIR;

      // Skip filter validations for FHIR datasets
      if (!isFhirDataset) {
        // If cohort filter checkbox is selected but no cohort was selected
        if (formData.cohortDefinitionId === "" && rootFilterCheckbox.isCohortFilterSelected) {
          setFeedback({
            type: "error",
            message: getText(i18nKeys.COPY_STUDY_DIALOG__COHORT_NOT_CHOSEN),
          });
          return;
        }

        // If table filter checkbox is selected but no table was selected
        if (
          formData.copyStudySchemaMetadata.filter((tableMetadata: CopyStudyTableMetadata) => tableMetadata.isSelected)
            .length === 0 &&
          rootFilterCheckbox.isTableFilterSelected
        ) {
          setFeedback({
            type: "error",
            message: getText(i18nKeys.COPY_STUDY_DIALOG__NO_TABLE_CHOSEN),
          });
          return;
        }
      }

      if (!formData.paConfigId) {
        setFeedback({
          type: "error",
          message: getText(i18nKeys.COPY_STUDY_DIALOG__PA_CONFIG_REQUIRED),
        });
        return;
      }

      setFeedback({});
      const { name, date, copyStudySchemaMetadata, cohortDefinitionId } = formData;

      // Create snapshot copy config object (skip for FHIR datasets)
      const snapshotCopyConfig: SnapshotCopyConfig = {};
      if (!isFhirDataset) {
        // If date filter is selected, create timestamp for snapshot config
        if (rootFilterCheckbox.isDateFilterSelected) {
          snapshotCopyConfig.timestamp = `${date} 23:59:59`;
        }
        // If Table filter is selected, create tableConfig for snapshot config
        if (rootFilterCheckbox.isTableFilterSelected) {
          snapshotCopyConfig.tableConfig = copyStudySchemaMetadata
            .filter((tableMetadata: CopyStudyTableMetadata) => tableMetadata.isSelected)
            .map((tableMetadata: CopyStudyTableMetadata) => ({
              tableName: tableMetadata.tableName,
              columnsToBeCopied: tableMetadata.tableColumnsMetadata
                .filter((columnMetaData: CopyStudyColumnMetadata) => columnMetaData.isSelected)
                .map((columnMetaData: CopyStudyColumnMetadata) => columnMetaData.columnName),
            }));
        }
        // If Cohort filter is selected, create patientsToBeCopied for snapshot config
        if (rootFilterCheckbox.isCohortFilterSelected) {
          snapshotCopyConfig.patientsToBeCopied = cohortDefinitionList.filter(
            (cohort) => cohort.id == cohortDefinitionId
          )[0].patientIds;
        }
      }

      const input: CopyStudyInput = {
        newStudyName: name,
        sourceStudyId: study.id,
        sourceType: study.type as SourceDatasetType,
        snapshotLocation: "DB",
        dataModel: study.dataModel,
        type: formData.type,
        detail: {
          name: name,
          summary: "",
          description: "",
          showRequestAccess: false,
        },
        paConfigId: formData.paConfigId,
        cdmSchemaValue: study.schemaName,
        vocabSchemaValue: study.vocabSchemaName,
        resultsSchemaValue: study.resultsSchemaName,
      };
      // If snapshotCopyConfig is not empty, add to CopyStudyInput
      if (!(Object.keys(snapshotCopyConfig).length === 0)) {
        input.snapshotCopyConfig = snapshotCopyConfig;
      }

      try {
        setLoading(true);
        const gatewayAPI = new Gateway();
        const result = await gatewayAPI.copyDataset(input);
        setCreatedDatasetName(name);
        setFlowRunId((result as any)?.flowRunId ?? null);
      } catch (err: any) {
        setFeedback({
          type: "error",
          message: err.data,
        });
      } finally {
        setLoading(false);
      }
    },
    [formData, study, setLoading, handleClose, cohortDefinitionList, rootFilterCheckbox, getText]
  );

  const handleCheckboxTableChange = (event: ChangeEvent<HTMLInputElement>) => {
    const tableName = event.target.id;
    const isChecked = event.target.checked;

    // If table name checkbox is checked, set tableMetadata isSelected and all corresponding columnMetadata in table isSelected to checkbox boolean value
    setFormData({
      ...formData,
      copyStudySchemaMetadata: formData.copyStudySchemaMetadata.map((tableMetadata: CopyStudyTableMetadata) => {
        if (tableMetadata.tableName === tableName) {
          return {
            ...tableMetadata,
            tableColumnsMetadata: tableMetadata.tableColumnsMetadata.map((columnMetadata: CopyStudyColumnMetadata) => {
              return {
                ...columnMetadata,
                // Set all columns in table's isSelected to checkbox checked value
                isSelected: isChecked,
              };
            }),
            // Set table isSelected to checkbox checked value
            isSelected: isChecked,
          };
        } else {
          return tableMetadata;
        }
      }),
    });
  };

  const handleCheckboxColumnChange = (event: ChangeEvent<HTMLInputElement>) => {
    const [tableName, columnName] = event.target.id.split("-");
    const isChecked = event.target.checked;

    // If table name checkbox is checked, set tableMetadata isSelected and all corresponding columnMetadata in table isSelected to checkbox boolean value
    setFormData({
      ...formData,
      copyStudySchemaMetadata: formData.copyStudySchemaMetadata.map((tableMetadata: CopyStudyTableMetadata) => {
        if (tableMetadata.tableName === tableName) {
          return {
            ...tableMetadata,
            tableColumnsMetadata: tableMetadata.tableColumnsMetadata.map((columnMetadata: CopyStudyColumnMetadata) => {
              if (columnMetadata.columnName === columnName) {
                return {
                  ...columnMetadata,
                  // Set corresponding column in table isSelected to checkbox checked value
                  isSelected: isChecked,
                };
              } else {
                return columnMetadata;
              }
            }),
          };
        } else {
          return tableMetadata;
        }
      }),
    });
  };

  const handleCohortDefinitionChange = (value: string) => {
    setFormData((prevState) => ({ ...prevState, cohortDefinitionId: value }));
  };

  if (createdDatasetName) {
    return (
      <FlowRunNotificationDialog
        title={getText(i18nKeys.COPY_STUDY_DIALOG__DATAMART_CREATED_TITLE)}
        open={open}
        onClose={() => handleClose("success")}
        description={getText(i18nKeys.COPY_STUDY_DIALOG__DATAMART_CREATED_DESCRIPTION, [createdDatasetName])}
        flowRunId={flowRunId}
      />
    );
  }

  return (
    <Dialog
      className="copy-study-dialog"
      title={getText(i18nKeys.COPY_STUDY_DIALOG__CREATE_DATA_MART, [String(study?.studyDetail?.name)])}
      closable
      open={open}
      onClose={() => handleClose("cancelled")}
      feedback={feedback}
    >
      <Divider />
      <div className="copy-study-dialog__content">
        <form onSubmit={handleCopyStudy}>
          <div className="u-padding-vertical--normal">
            <d4l-input
              // @ts-ignore
              ref={nameRef}
              label={getText(i18nKeys.COPY_STUDY_DIALOG__NEW_DATASET_NAME)}
              value={formData.name}
              required
            />
          </div>
          {/* Hide filters for FHIR datasets */}
          {study?.type !== SourceDatasetType.FHIR && (
            <>
              {!isWebApiParent && (
                <div className="snapshotdate__filtergroup">
                  <Checkbox
                    checked={rootFilterCheckbox.isDateFilterSelected}
                    checkbox-id={"isDateFilterSelected"}
                    label={getText(i18nKeys.COPY_STUDY_DIALOG__DATE_FILTER)}
                    onChange={(event: ChangeEvent<HTMLInputElement>) => {
                      handleRootFilterCheckboxChange(event);
                    }}
                  />
                  {rootFilterCheckbox.isDateFilterSelected && (
                    <TextField
                      variant="standard"
                      id="date"
                      type="date"
                      value={formData.date}
                      InputLabelProps={{
                        shrink: true,
                      }}
                      onChange={handleTimestampChange}
                      disabled={!rootFilterCheckbox.isDateFilterSelected}
                    />
                  )}
                </div>
              )}
              {!isWebApiParent && (
                <div className="u-padding-vertical--normal snapshotcohort__filtergroup">
                  <Checkbox
                    checked={rootFilterCheckbox.isCohortFilterSelected}
                    checkbox-id={"isCohortFilterSelected"}
                    label={getText(i18nKeys.COPY_STUDY_DIALOG__COHORT_FILTER)}
                    onChange={(event: ChangeEvent<HTMLInputElement>) => {
                      handleRootFilterCheckboxChange(event);
                    }}
                  />
                  {rootFilterCheckbox.isCohortFilterSelected && (
                    <CohortFilter
                      cohortDefinitionId={formData.cohortDefinitionId}
                      cohortDefinitionList={cohortDefinitionList}
                      handleCohortDefinitionChange={handleCohortDefinitionChange}
                      loading={isFetchingCohortDefinition}
                      error={cohortDefinitionFetchError}
                    ></CohortFilter>
                  )}
                </div>
              )}
              <div className="snapshotmetadata__filtergroup">
                <Checkbox
                  checked={rootFilterCheckbox.isTableFilterSelected}
                  checkbox-id={"isTableFilterSelected"}
                  label={getText(i18nKeys.COPY_STUDY_DIALOG__TABLE_FILTER)}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    handleRootFilterCheckboxChange(event);
                  }}
                />
                {rootFilterCheckbox.isTableFilterSelected && (
                  <SchemaFilter
                    copyStudySchemaMetadata={formData.copyStudySchemaMetadata}
                    handleCheckboxTableChange={handleCheckboxTableChange}
                    handleCheckboxColumnChange={handleCheckboxColumnChange}
                    loading={isFetchingcopyStudyMetadata}
                    error={copyStudyMetadataFetchError}
                  ></SchemaFilter>
                )}
              </div>
            </>
          )}
          <div className="snapshotmetadata__filtergroup">
            <FormControl sx={styles} className="select" variant="standard" fullWidth>
              <InputLabel htmlFor="cache-dataset-option">
                {getText(i18nKeys.COPY_STUDY_DIALOG__CACHE_DATASET_TYPE)}
              </InputLabel>
              <Select
                sx={styles}
                value={formData.type}
                onChange={(event: SelectChangeEvent<string>) =>
                  setFormData({ ...formData, type: event.target.value as CacheDatasetType })
                }
                inputProps={{
                  name: "cacheDatasetType",
                  id: "cache-dataset-option",
                }}
              >
                {DatasetMap[study?.type as SourceDatasetType | WebApiDatasetType]?.map((type) => (
                  <MenuItem sx={styles} key={type} value={type}>
                    {type}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>
          <div className="snapshotmetadata__filtergroup">
            <FormControl sx={styles} className="select" variant="standard" fullWidth>
              <InputLabel htmlFor="pa-config-option">{getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__PA_CONFIG)}</InputLabel>
              <Select
                sx={styles}
                value={formData.paConfigId}
                onChange={(event: SelectChangeEvent<string>) =>
                  setFormData({ ...formData, paConfigId: event.target.value })
                }
                inputProps={{
                  name: "paConfigOption",
                  id: "pa-config-option",
                }}
              >
                {paConfigs?.map((config) => (
                  <MenuItem sx={styles} key={config.configId} value={config.configId}>
                    {config.configName}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>
          <Divider />
          <div className="button-group-actions">
            <Button
              type="button"
              text={getText(i18nKeys.COPY_STUDY_DIALOG__CANCEL)}
              onClick={() => handleClose("cancelled")}
              variant="outlined"
              block
              disabled={loading}
            />
            <Button type="submit" text={getText(i18nKeys.COPY_STUDY_DIALOG__CREATE)} block loading={loading} />
          </div>
        </form>
      </div>
    </Dialog>
  );
};

export default CopyStudyDialog;
