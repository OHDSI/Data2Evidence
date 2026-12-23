import React, { FC, useEffect, useRef, useState } from "react";
import Divider from "@mui/material/Divider";
import FormControl from "@mui/material/FormControl";
import FormLabel from "@mui/material/FormLabel";
import Grid from "@mui/material/Grid";
import { Button, Dialog, TermsOfUseIcon } from "@portal/components";
import { api } from "../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../contexts";
import { useResourceUploadConfig } from "../../../../hooks";
import { Study } from "../../../../types";
import { getFileExtension, getFileSizeDisplay } from "../../../../utils";
import { formatMaxFileSize } from "../../../../utils/resourceUpload";
import { withNames } from "../../../../utils/withNames";
// Same file field and actions as the resource upload dialog, as in the design.
import "../DatasetResourcesDialog/DatasetResourceUploadConfirmDialog/DatasetResourceUploadConfirmDialog.scss";

type ImportError =
  | "type"
  | "size"
  | "empty"
  | "name"
  | "corrupt"
  | "invalid"
  | "blocked"
  | "scan-unavailable"
  | "failed";

const SERVER_ERRORS: ImportError[] = ["type", "size", "empty", "name", "corrupt", "invalid", "blocked", "scan-unavailable"];
const FILE_NAME = /^[A-Za-z0-9 ._-]+$/;

// The design's browser checks, in its order; the server checks the same again.
export const checkDataQualityFile = (file: File, maxFileSizeBytes?: number): ImportError | undefined => {
  if (getFileExtension(file.name).toLowerCase() !== "json" || !["", "application/json"].includes(file.type)) return "type";
  if (maxFileSizeBytes !== undefined && file.size > maxFileSizeBytes) return "size";
  if (file.size === 0) return "empty";
  if (!FILE_NAME.test(file.name)) return "name";
  return undefined;
};

interface DataQualityImportDialogProps {
  dataset: Study;
  file: File;
  onClose: () => void;
}

const DataQualityImportDialog: FC<DataQualityImportDialogProps> = ({ dataset, file, onClose }) => {
  const { getText, i18nKeys } = useTranslation();
  const { setFeedback } = useFeedback();
  const [uploadConfig, loadingConfig] = useResourceUploadConfig();
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState<ImportError>();
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  const maxFileSizeBytes = uploadConfig?.maxFileSizeBytes;
  const error = checkDataQualityFile(file, maxFileSizeBytes) ?? serverError;
  const messages: Record<ImportError, string> = {
    type: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_TYPE),
    size: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_SIZE, [formatMaxFileSize(maxFileSizeBytes ?? 0)]),
    empty: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_EMPTY),
    name: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_NAME),
    corrupt: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_CORRUPTED),
    invalid: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_INVALID),
    blocked: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_BLOCKED),
    "scan-unavailable": getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_SCAN_UNAVAILABLE),
    failed: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_FAILED),
  };

  const handleImport = async () => {
    const controller = (request.current = new AbortController());
    setLoading(true);
    try {
      await api.dataflow.uploadDataQuality(dataset.id, file, controller.signal);
      setFeedback({
        type: "success",
        variant: "alert",
        autoClose: 5000,
        richMessage: withNames(getText(i18nKeys.DQD_IMPORT_DIALOG__SUCCESS), [
          { bold: dataset.studyDetail?.name || dataset.id },
        ]),
      });
      onClose();
    } catch (err: any) {
      if (controller.signal.aborted) return;
      const code = err?.data?.code;
      setServerError(SERVER_ERRORS.includes(code) ? code : "failed");
      setLoading(false);
    }
  };

  return (
    <Dialog
      className="dataset-resource-upload-confirm-dialog"
      title={getText(i18nKeys.DQD_IMPORT_DIALOG__TITLE)}
      closable
      open
      onClose={onClose}
      feedback={error ? { type: "error", message: messages[error] } : undefined}
    >
      <Divider />
      <div className="dataset-resource-upload-confirm-dialog__content">
        <FormControl variant="standard" fullWidth>
          <FormLabel>{getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__FILE)}</FormLabel>
          <Grid
            container
            data-testid="dqd-import-file"
            className={`dataset-resource-upload-confirm-dialog__file${
              error ? " dataset-resource-upload-confirm-dialog__file--error" : ""
            }`}
          >
            <Grid item xs={7} style={{ overflowWrap: "anywhere" }}>
              <TermsOfUseIcon style={{ marginRight: 10 }} />
              {file.name}
            </Grid>
            <Grid item xs={3} justifyContent="flex-end">
              {getFileSizeDisplay(file.size)}
            </Grid>
            <Grid item xs={2} justifyContent="flex-end">
              {getFileExtension(file.name).toUpperCase()}
            </Grid>
          </Grid>
        </FormControl>
      </div>
      <Divider />
      {/* After an error the design offers only Dismiss. */}
      <div className={`button-group-actions${error ? " button-group-actions--single" : ""}`}>
        {error ? (
          <Button text={getText(i18nKeys.DQD_IMPORT_DIALOG__DISMISS)} onClick={onClose} variant="outlined" block />
        ) : (
          <>
            <Button
              text={getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL)}
              onClick={onClose}
              variant="outlined"
              block
            />
            <Button
              text={getText(loading ? i18nKeys.DQD_IMPORT_DIALOG__IMPORTING : i18nKeys.DQD_IMPORT_DIALOG__IMPORT)}
              onClick={handleImport}
              block
              loading={loading}
              disabled={loadingConfig}
            />
          </>
        )}
      </div>
    </Dialog>
  );
};

export default DataQualityImportDialog;
