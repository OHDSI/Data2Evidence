import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { Button, Checkbox, Dialog, RadioGroup, Select, TextField, Tooltip } from "ui-react";
import React, { FC, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../../../axios/api";
import { FEATURE_FHIR_SERVER } from "../../../../config";
import { useTranslation } from "../../../../contexts";
import { useEnabledFeatures, usePaConfigs, useTenant } from "../../../../hooks";
import FlowRunNotificationDialog from "../FlowRunNotificationDialog/FlowRunNotificationDialog";
import {
  CacheDatasetType,
  CloseDialogType,
  Feedback,
  IDatabase,
  NewStudyInput,
  SourceDatasetType,
  Study,
  WebApiDatasetType,
} from "../../../../types";
import { filterCreatableDataModels, isWebApiManagedDataset, parseDatamodelOption } from "./datasetType";
import { DataSourceCategory, DEFAULT_SCHEMA_OPTION } from "../dataSourceCategory";
import "./AddDataSourceDialog.scss";

interface AddDataSourceDialogProps {
  open: boolean;
  onClose?: (type: CloseDialogType, schemaOption?: string) => void;
  loading: boolean;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  studies: Study[];
  databases: IDatabase[];
}

const customDataModelOption: Datamodel = {
  flowName: "custom-flow",
  datamodel: "custom",
  flowId: "",
};

const hanaDatasetTypeOptions: { title: string; type: CacheDatasetType }[] = [
  { title: "OMOP", type: CacheDatasetType.OMOP },
  { title: "Non-OMOP", type: CacheDatasetType.NON_OMOP },
];

interface FormData {
  category: string;
  type: string;
  tokenStudyCode: string;
  schemaOption: string;
  cdmSchemaValue: string;
  isSameCdmSchemaForVocab: boolean;
  vocabSchemaValue: string;
  resultsSchemaValue: string;
  autoGenerateResultsSchema: boolean;
  name: string;
  summary: string;
  showRequestAccess: boolean;
  dataModel: string;
  dataModelCustom: string;
  plugin: string;
  databaseCode: string;
  dialect: string;
  paConfigId: string;
  visibilityStatus: string;
}

interface FormError {
  tenantId: {
    required: boolean;
  };
  schemaOption: {
    required: boolean;
  };
  cdmSchemaValue: {
    required: boolean;
  };
  vocabSchemaValue: {
    required: boolean;
  };
  resultsSchemaValue: {
    required: boolean;
  };
  tokenStudyCode: {
    required: boolean;
    valid: boolean;
  };
  dataModel: {
    required: boolean;
  };
  dataModelCustom: {
    required: boolean;
  };
  databaseCode: {
    required: boolean;
  };
  paConfigId: {
    required: boolean;
  };
  name: {
    required: boolean;
  };
  type: {
    required: boolean;
  };
}

const EMPTY_FORM_ERROR: FormError = {
  tenantId: { required: false },
  tokenStudyCode: { required: false, valid: false },
  schemaOption: { required: false },
  cdmSchemaValue: { required: false },
  vocabSchemaValue: { required: false },
  resultsSchemaValue: { required: false },
  dataModel: { required: false },
  dataModelCustom: { required: false },
  databaseCode: { required: false },
  paConfigId: { required: false },
  name: { required: false },
  type: { required: false },
};

const EMPTY_FORM_DATA: FormData = {
  category: "",
  type: SourceDatasetType.SOURCE,
  tokenStudyCode: "",
  schemaOption: "",
  cdmSchemaValue: "", //Optional
  isSameCdmSchemaForVocab: true,
  vocabSchemaValue: "", //Optional
  resultsSchemaValue: "",
  autoGenerateResultsSchema: false,
  name: "",
  summary: "",
  showRequestAccess: false,
  dataModel: "", //Optional
  dataModelCustom: "", //Optional
  plugin: "",
  databaseCode: "", //Optional
  dialect: "",
  paConfigId: "",
  visibilityStatus: "HIDDEN",
};

/**
 * Schema Options Values
 */
interface dropdownOption {
  title: string;
  type: string;
}

interface Datamodel {
  flowName: string;
  datamodel: string;
  flowId: string;
}

export const SchemaTypes = {
  CreateCDM: "create_cdm",
  NoCDM: "no_cdm",
  FHIR: "fhir",
  CustomCDM: "custom_cdm",
  ExistingCDM: "existing_cdm",
};

/**
 * Dialog shown when user is adding a study in admin portal
 * @param param0 AddDataSourceDialogProps
 * @returns The dialog object
 */
const AddDataSourceDialog: FC<AddDataSourceDialogProps> = ({ open, onClose, loading, setLoading, databases }) => {
  const { getText, i18nKeys } = useTranslation();
  const [tenant] = useTenant();
  const [formData, setFormData] = useState<FormData>(EMPTY_FORM_DATA);
  const [formError, setFormError] = useState<FormError>(EMPTY_FORM_ERROR);
  const [dataModelOptions, setDataModelOptions] = useState<string[]>([]);
  const [paConfigs] = usePaConfigs();

  const [feedback, setFeedback] = useState<Feedback>({});
  const [featureFlags] = useEnabledFeatures();
  const [flowRunId, setFlowRunId] = useState<string | null>(null);
  const [createdDatasetName, setCreatedDatasetName] = useState<string>("");

  const categoryOptions: dropdownOption[] = useMemo(() => {
    const result: dropdownOption[] = [
      {
        title: "OMOP",
        type: DataSourceCategory.OMOP,
      },
    ];

    if (featureFlags.includes(FEATURE_FHIR_SERVER)) {
      result.push({
        title: "FHIR",
        type: DataSourceCategory.FHIR,
      });
    }

    result.push({ title: "No CDM", type: DataSourceCategory.NO_CDM });

    return result;
  }, [featureFlags]);

  const isOmopCategory = formData.category === DataSourceCategory.OMOP;
  const isFhirCategory = formData.category === DataSourceCategory.FHIR;
  const isNoCdmCategory = formData.category === DataSourceCategory.NO_CDM;

  const displayDatabases = isOmopCategory;

  const displayDataModels = useMemo(
    () => isOmopCategory && !!formData.databaseCode,
    [isOmopCategory, formData.databaseCode]
  );

  const displayCustomDataModelInput = useMemo(
    () => formData.dataModel.split(" ")[0] === customDataModelOption.datamodel,
    [formData.dataModel]
  );

  const displayResultsSchemaInput = isOmopCategory;

  const handleClose = useCallback(
    (type: CloseDialogType) => {
      const createdSchemaOption = type === "success" ? formData.schemaOption : undefined;
      setFeedback({});
      setFormData(EMPTY_FORM_DATA);
      setFormError(EMPTY_FORM_ERROR);
      setFlowRunId(null);
      setCreatedDatasetName("");
      typeof onClose === "function" && onClose(type, createdSchemaOption);
    },
    [formData.schemaOption, onClose]
  );

  const isWebApiManaged = useMemo(
    () => isOmopCategory && isWebApiManagedDataset(formData.dialect, formData.type),
    [isOmopCategory, formData.dialect, formData.type]
  );

  const filteredDataModelOptions = useMemo(
    () => filterCreatableDataModels(dataModelOptions, isWebApiManaged, formData.dialect),
    [dataModelOptions, isWebApiManaged, formData.dialect]
  );

  const getDataModels = useCallback(async () => {
    try {
      const dataModelResult: Datamodel[] = await api.dataflow.getDatamodels();

      if (formData.schemaOption === SchemaTypes.ExistingCDM) {
        dataModelResult.push(customDataModelOption);
      }

      const dataModelOptions = dataModelResult.map((dataModel: Datamodel) => {
        return `${dataModel.datamodel} [${dataModel.flowName}]`;
      });

      setDataModelOptions(dataModelOptions);
    } catch (error) {
      console.error(error);
    }
  }, [formData.schemaOption]);

  useEffect(() => {
    if (isOmopCategory && formData.databaseCode) {
      const db = databases.find((db) => db.code === formData.databaseCode);
      if (db) {
        getDataModels();
      }
    }
  }, [databases, formData.databaseCode, getDataModels, isOmopCategory]);

  const handleFormDataChange = useCallback((changes: { [field: string]: any }) => {
    setFormData((formData) => ({ ...formData, ...changes }));
  }, []);

  const tokenIsValid = useCallback((token: string) => {
    const tokenFormat = /^[a-zA-Z0-9_]{1,80}$/;
    if (token.match(tokenFormat)) {
      return true;
    }
  }, []);

  const isFormError = useCallback(() => {
    const {
      tokenStudyCode,
      category,
      schemaOption,
      cdmSchemaValue,
      isSameCdmSchemaForVocab,
      vocabSchemaValue,
      resultsSchemaValue,
      dataModel,
      dataModelCustom,
      databaseCode,
      paConfigId,
      name,
    } = formData;

    let formError: FormError | {} = {};
    if (!tokenStudyCode) {
      formError = { ...formError, tokenStudyCode: { required: true } };
    }

    if (tokenStudyCode && !tokenIsValid(tokenStudyCode)) {
      formError = { ...formError, tokenStudyCode: { valid: true } };
    }

    if (isOmopCategory && !databaseCode) {
      formError = { ...formError, databaseCode: { required: true } };
    }

    if (!category) {
      formError = { ...formError, schemaOption: { required: true } };
    }

    if ([SchemaTypes.ExistingCDM].includes(schemaOption) && cdmSchemaValue == "") {
      formError = { ...formError, cdmSchemaValue: { required: true } };
    }

    if (isOmopCategory && dataModel == "") {
      formError = { ...formError, dataModel: { required: true } };
    }

    if (schemaOption === SchemaTypes.ExistingCDM && dataModel === customDataModelOption.datamodel && !dataModelCustom) {
      formError = { ...formError, dataModelCustom: { required: true } };
    }

    if (
      [SchemaTypes.CreateCDM, SchemaTypes.CustomCDM, SchemaTypes.ExistingCDM].includes(schemaOption) &&
      !isSameCdmSchemaForVocab &&
      !vocabSchemaValue
    ) {
      formError = { ...formError, vocabSchemaValue: { required: true } };
    }

    // Result schema is only required if:
    // 1. Not FHIR
    // 2. Either not CreateCDM, OR CreateCDM but use default result schema is unchecked
    if (
      !resultsSchemaValue &&
      isOmopCategory &&
      !(schemaOption === SchemaTypes.CreateCDM && formData.autoGenerateResultsSchema)
    ) {
      formError = { ...formError, resultsSchemaValue: { required: true } };
    }

    if (!isNoCdmCategory && !paConfigId) {
      formError = { ...formError, paConfigId: { required: true } };
    }

    if (!name.trim()) {
      formError = { ...formError, name: { required: true } };
    }

    if (Object.keys(formError).length > 0) {
      console.error("Validation errors:", formError);
      setFormError({ ...EMPTY_FORM_ERROR, ...(formError as FormError) });
      return true;
    }
    return false;
  }, [formData, isNoCdmCategory, isOmopCategory, tokenIsValid]);

  const handleSubmit = useCallback(async () => {
    console.log("Submitting form data:", formData);
    const hasError = isFormError();
    if (hasError) {
      console.error("Form has errors. Current formData:", formData);
      return;
    }

    setFeedback({});
    setFormError(EMPTY_FORM_ERROR);

    const {
      type,
      tokenStudyCode,
      schemaOption,
      cdmSchemaValue,
      vocabSchemaValue,
      resultsSchemaValue,
      name,
      summary,
      showRequestAccess,
      dataModel,
      dataModelCustom,
      databaseCode,
      dialect,
      paConfigId,
      visibilityStatus,
    } = formData;
    const dataModelDetails = isOmopCategory ? parseDatamodelOption(dataModel) : { dataModel: "", plugin: "" };
    const parsedDataModel =
      dataModelDetails.dataModel === customDataModelOption.datamodel ? dataModelCustom : dataModelDetails.dataModel;

    const parsedDatasetType = isNoCdmCategory ? undefined : dialect === "hana" ? `hana__${type}` : type;

    const input: NewStudyInput = {
      tenantId: tenant?.id || "",
      detail: {
        name: name.trim(),
        summary: summary.trim(),
        description: "",
        showRequestAccess,
      },
      type: parsedDatasetType,
      tokenStudyCode,
      schemaOption,
      cdmSchemaValue: isOmopCategory ? cdmSchemaValue : undefined,
      vocabSchemaValue: isOmopCategory ? vocabSchemaValue : undefined,
      resultsSchemaValue: isOmopCategory ? resultsSchemaValue : undefined,
      // FHIR sends "" as before: older services call dataModel.replace on every listed row.
      dataModel: isNoCdmCategory ? undefined : parsedDataModel,
      plugin: isOmopCategory ? dataModelDetails.plugin : undefined,
      databaseCode: isOmopCategory ? databaseCode : undefined,
      dialect: isOmopCategory ? dialect : undefined,
      paConfigId: isNoCdmCategory ? undefined : paConfigId,
      visibilityStatus: dialect === "hana" ? "DEFAULT" : visibilityStatus,
      attributes: [],
      tags: [],
      dashboards: [],
      webApiManaged: isOmopCategory ? isWebApiManaged : false,
    };

    try {
      setLoading(true);
      const result = await api.gateway.createDataset(input);

      setCreatedDatasetName(name.trim());
      setFlowRunId((result as any)?.flowRunId ?? null);
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err.data?.message || err.data,
      });
      console.error("err", err.data);
    } finally {
      setLoading(false);
    }
  }, [formData, tenant, isFormError, setLoading, isNoCdmCategory, isOmopCategory, isWebApiManaged]);

  if (createdDatasetName) {
    return (
      <FlowRunNotificationDialog
        title={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__DATA_SOURCE_CREATED_TITLE)}
        open={open}
        onClose={() => handleClose("success")}
        description={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__DATA_SOURCE_CREATED_DESCRIPTION, [createdDatasetName])}
        flowRunId={flowRunId}
      />
    );
  }

  return (
    <Dialog
      title={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__ADD_DATA_SOURCE)}
      banner={feedback?.message && { severity: feedback.type ?? "error", message: feedback.message }}
      size="l"
      open={open}
      busy={loading}
      onClose={() => handleClose("cancelled")}
      leadingActions={
        <Button variant="ghost" onClick={() => handleClose("cancelled")} disabled={loading}>
          {getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__CANCEL)}
        </Button>
      }
      actions={
        <Button variant="primary" onClick={handleSubmit} loading={loading}>
          {getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__ADD_DATA_SOURCE)}
        </Button>
      }
    >
      <div className="add-data-source-dialog__content">
        <div className="add-data-source-dialog__section-label">DATA SOURCE INFO</div>
        <div>
          <TextField
            required
            label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__DATA_SOURCE_NAME)}
            value={formData.name}
            onChange={(value) => handleFormDataChange({ name: value })}
            maxlength={50}
            errorMessages={formError.name.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined}
          />
          <div className="add-data-source-dialog__helper-row">
            <span>Displayed on buttons and headers</span>
            <span>{formData.name.length}/50</span>
          </div>
        </div>
        <div>
          <TextField
            label={
              <>
                Data source code<span className="add-data-source-dialog__asterisk"> *</span>
                <Tooltip
                  placement="top-start"
                  title={
                    <>
                      A short, unique name for this data source. Use it to:
                      <ul className="add-data-source-dialog__tooltip-list">
                        <li>Link this data source to other apps through the API</li>
                        <li>Name the default CDM schema when you create a new one (for OMOP data sources only)</li>
                      </ul>
                      You can&apos;t change it after the data source is created.
                    </>
                  }
                >
                  {/* Focusable so keyboard users can open the tooltip too. */}
                  <span
                    tabIndex={0}
                    role="button"
                    aria-label="About the data source code"
                    className="add-data-source-dialog__info-trigger add-data-source-dialog__label-icon"
                  >
                    <InfoOutlinedIcon fontSize="inherit" />
                  </span>
                </Tooltip>
              </>
            }
            inputProps={{ "aria-label": "Data source code", "aria-required": true }}
            value={formData.tokenStudyCode}
            onChange={(value) => handleFormDataChange({ tokenStudyCode: value })}
            // Create CDM rejects codes over 48 characters, so keep the limit develop had.
            maxlength={48}
            errorMessages={[
              ...(formError.tokenStudyCode.required ? [getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED)] : []),
              ...(formError.tokenStudyCode.valid
                ? [getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__ENTER_VALID_DATA_SOURCE_CODE)]
                : []),
            ]}
          />
          <div className="add-data-source-dialog__field-hint">
            {getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__DATA_SOURCE_CODE_ALLOWED_VALUES)}
          </div>
        </div>
        <div>
          <TextField
            multiline
            rows={2}
            className="add-data-source-dialog__summary"
            label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__DATA_SOURCE_SUMMARY)}
            value={formData.summary}
            onChange={(value) => handleFormDataChange({ summary: value })}
            maxlength={200}
          />
          <div className="add-data-source-dialog__helper-row">
            <span>A short description shown on the data source list</span>
            <span>{formData.summary.length}/200</span>
          </div>
        </div>
        <div>
          <Select
            required
            label="Data source category"
            value={formData.category}
            items={categoryOptions.map((option) => ({ label: option.title, value: option.type }))}
            errorMessages={
              formError.schemaOption.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
            }
            onChange={(value) => {
              const category = value as DataSourceCategory;
              const schemaOption = DEFAULT_SCHEMA_OPTION[category];
              const newType = category === DataSourceCategory.FHIR ? SourceDatasetType.FHIR : SourceDatasetType.SOURCE;
              handleFormDataChange({
                category,
                schemaOption,
                cdmSchemaValue: "",
                isSameCdmSchemaForVocab: true,
                vocabSchemaValue: "",
                resultsSchemaValue: "",
                autoGenerateResultsSchema: false,
                databaseCode: "",
                dialect: "",
                type: newType,
                dataModel: "",
                dataModelCustom: "",
                paConfigId: "",
              });
            }}
          />
          {isNoCdmCategory && (
            <div className="add-data-source-dialog__field-hint">
              No database or schema is set up. After creating it, you can upload data quality and characterization
              results.
            </div>
          )}
        </div>
        <div className="add-data-source-dialog__section-label">CONFIGURATION</div>
        {!formData.category && (
          <div className="add-data-source-dialog__empty-configuration">
            Choose data source category first to see configuration fields.
          </div>
        )}
        {isNoCdmCategory && (
          <div className="add-data-source-dialog__info-banner">
            <InfoOutlinedIcon fontSize="small" />
            <span>
              No configuration needed for No CDM data source. After creating it, you can upload data quality and
              characterization results.
            </span>
          </div>
        )}
        {displayDatabases && (
          <div>
            <Select
              required
              label="Database"
              value={formData.databaseCode}
              items={(databases ?? []).map((db) => ({ label: `${db.code}-${db.dialect}`, value: db.code }))}
              errorMessages={
                formError.databaseCode.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
              }
              onChange={(value) => {
                const db = databases.find((candidate) => candidate.code === value);
                const isHana = db?.dialect === "hana";
                handleFormDataChange({
                  databaseCode: db?.code || "",
                  dialect: db?.dialect || "",
                  cdmSchemaValue: "",
                  vocabSchemaValue: "",
                  dataModel: "",
                  // HANA Type is optional in the design, so start it on OMOP.
                  type: isHana ? CacheDatasetType.OMOP : SourceDatasetType.SOURCE,
                });
              }}
            />
          </div>
        )}

        {displayDataModels && (
          <div>
            <Select
              required
              label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__DATA_MODEL_OPTION)}
              value={formData.dataModel}
              items={(filteredDataModelOptions ?? []).map((model) => ({ label: model, value: model }))}
              errorMessages={
                formError.dataModel.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
              }
              onChange={(value) => handleFormDataChange({ dataModel: value as string })}
            />
          </div>
        )}
        {displayCustomDataModelInput && isOmopCategory && (
          <div>
            <TextField
              label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__CUSTOM_DATA_MODEL_OPTION)}
              value={formData.dataModelCustom}
              onChange={(value) => handleFormDataChange({ dataModelCustom: value })}
              errorMessages={
                formError.dataModelCustom.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
              }
            />
          </div>
        )}

        {isFhirCategory && <TextField disabled label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__TYPE)} value="fhir" />}
        {isOmopCategory && formData.databaseCode && formData.dialect !== "hana" && (
          <>
            {/* WebAPI-managed is the only mode today, so the choice is fixed. */}
            <Select
              required
              label="Management mode"
              value="webapi-managed"
              items={[{ label: "WebAPI - managed", value: "webapi-managed" }]}
            />
            <Select
              disabled
              label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__TYPE)}
              value={WebApiDatasetType.WEBAPI}
              items={[{ label: "WebAPI", value: WebApiDatasetType.WEBAPI }]}
            />
          </>
        )}
        {isOmopCategory && formData.dialect === "hana" && (
          <div>
            <Select
              label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__HANA_TYPE)}
              value={formData.type}
              items={hanaDatasetTypeOptions.map((option) => ({ label: option.title, value: option.type }))}
              onChange={(value) => handleFormDataChange({ type: value as CacheDatasetType, dataModel: "" })}
            />
          </div>
        )}

        {isOmopCategory && (
          <>
            <div className="add-data-source-dialog__section-label">CDM SCHEMA</div>
            <RadioGroup
              row
              name="cdmSchemaOption"
              value={formData.schemaOption}
              options={[
                {
                  label: (
                    <>
                      Create new schema
                      <Tooltip
                        placement="right"
                        title="The new schema will be named after your data source code. To use a schema that already exists, choose “Use existing schema” and enter its name below."
                      >
                        <span
                          tabIndex={0}
                          role="button"
                          aria-label="About creating a new schema"
                          className="add-data-source-dialog__info-trigger add-data-source-dialog__option-icon"
                          onClick={(event) => event.preventDefault()}
                        >
                          <InfoOutlinedIcon fontSize="inherit" />
                        </span>
                      </Tooltip>
                    </>
                  ),
                  value: SchemaTypes.CreateCDM,
                },
                { label: "Use existing schema", value: SchemaTypes.ExistingCDM },
              ]}
              onChange={(schemaOption) =>
                handleFormDataChange({
                  schemaOption,
                  cdmSchemaValue: "",
                  vocabSchemaValue: "",
                  resultsSchemaValue: "",
                  autoGenerateResultsSchema: false,
                  // The custom data model is offered for an existing schema only.
                  ...(displayCustomDataModelInput ? { dataModel: "", dataModelCustom: "" } : {}),
                })
              }
            />
            {formData.schemaOption === SchemaTypes.ExistingCDM && (
              <TextField
                required
                label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__SCHEMA_NAME)}
                value={formData.cdmSchemaValue}
                onChange={(value) => {
                  const changes: Record<string, unknown> = { cdmSchemaValue: value };
                  if (formData.autoGenerateResultsSchema) changes.resultsSchemaValue = value ? `${value}_results` : "";
                  handleFormDataChange(changes);
                }}
                errorMessages={
                  formError.cdmSchemaValue.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
                }
              />
            )}

            <div className="add-data-source-dialog__section-label">VOCABULARY SCHEMA</div>
            <Checkbox
              checked={formData.isSameCdmSchemaForVocab}
              label="Use the same CDM schema for vocabulary schema"
              onChange={(checked) =>
                handleFormDataChange({
                  isSameCdmSchemaForVocab: checked,
                  ...(checked ? { vocabSchemaValue: "" } : {}),
                })
              }
            />
            {!formData.isSameCdmSchemaForVocab && (
              <TextField
                required
                label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__VOCAB_SCHEMA_NAME)}
                value={formData.vocabSchemaValue}
                onChange={(value) => handleFormDataChange({ vocabSchemaValue: value })}
                errorMessages={
                  formError.vocabSchemaValue.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
                }
              />
            )}

            <div className="add-data-source-dialog__section-label">RESULT SCHEMA</div>
            <Checkbox
              checked={formData.autoGenerateResultsSchema}
              label={
                <>
                  {getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__AUTO_GENERATE_RESULT_SCHEMA)}
                  <Tooltip
                    placement="right"
                    title={
                      <>
                        When checked, the result schema is named after your CDM schema, with “_results” added.
                        <br />
                        Example:{" "}
                        <code className="add-data-source-dialog__tooltip-code">cdm_synpuf → cdm_synpuf_results</code>
                        <br />
                        <br />
                        Uncheck to name it differently
                      </>
                    }
                  >
                    <span
                      tabIndex={0}
                      role="button"
                      aria-label="About the default result schema name"
                      className="add-data-source-dialog__info-trigger add-data-source-dialog__option-icon"
                      onClick={(event) => event.preventDefault()}
                    >
                      <InfoOutlinedIcon fontSize="inherit" />
                    </span>
                  </Tooltip>
                </>
              }
              onChange={(checked) =>
                handleFormDataChange({
                  autoGenerateResultsSchema: checked,
                  resultsSchemaValue: checked && formData.cdmSchemaValue ? `${formData.cdmSchemaValue}_results` : "",
                })
              }
            />
            {!formData.autoGenerateResultsSchema && displayResultsSchemaInput && (
              <TextField
                required
                label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__RESULT_SCHEMA_NAME)}
                value={formData.resultsSchemaValue}
                onChange={(value) => handleFormDataChange({ resultsSchemaValue: value })}
                errorMessages={
                  formError.resultsSchemaValue.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
                }
              />
            )}
          </>
        )}

        {(isOmopCategory || isFhirCategory) && (
          <>
            <div className="add-data-source-dialog__section-label">DATA EXPLORATION</div>
            <Select
              required
              label={getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__PA_CONFIG)}
              value={formData.paConfigId}
              items={(paConfigs ?? []).map((config) => ({ label: config.configName, value: config.configId }))}
              errorMessages={
                formError.paConfigId.required ? getText(i18nKeys.ADD_DATA_SOURCE_DIALOG__REQUIRED) : undefined
              }
              onChange={(value) => handleFormDataChange({ paConfigId: value as string })}
            />
          </>
        )}
      </div>
    </Dialog>
  );
};

export default AddDataSourceDialog;
