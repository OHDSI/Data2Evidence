import React, { FC } from "react";
import Divider from "@mui/material/Divider";
import FormControl from "@mui/material/FormControl";
import FormLabel from "@mui/material/FormLabel";
import Grid from "@mui/material/Grid";
import { Alert, Button, Dialog, TermsOfUseIcon } from "@portal/components";
import { useTranslation } from "../../../../contexts";
import { getFileExtension, getFileSizeDisplay } from "../../../../utils";
// Same file field and actions as the resource upload dialog, as in the design.
import "../DatasetResourcesDialog/DatasetResourceUploadConfirmDialog/DatasetResourceUploadConfirmDialog.scss";

export const RESULTS_FILE_NAME = /^[A-Za-z0-9 ._-]+$/;

interface ResultsImportDialogProps {
  title: string;
  files: File[];
  fileTestId: string;
  error?: string;
  info?: string;
  importing: boolean;
  disabled: boolean;
  onImport: () => void;
  onClose: () => void;
}

/** The layout shared by the data quality and data characterization imports. */
const ResultsImportDialog: FC<ResultsImportDialogProps> = ({
  title,
  files,
  fileTestId,
  error,
  info,
  importing,
  disabled,
  onImport,
  onClose,
}) => {
  const { getText, i18nKeys } = useTranslation();

  return (
    <Dialog
      className="dataset-resource-upload-confirm-dialog"
      title={title}
      closable
      open
      onClose={onClose}
      feedback={error ? { type: "error", message: error } : undefined}
    >
      <Divider />
      <div className="dataset-resource-upload-confirm-dialog__content">
        {info && !error && <Alert severity="info" message={info} inline />}
        <FormControl variant="standard" fullWidth>
          <FormLabel>{getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__FILE)}</FormLabel>
          {files.map((file, index) => (
            <Grid
              key={index}
              container
              data-testid={fileTestId}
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
          ))}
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
              text={getText(importing ? i18nKeys.DQD_IMPORT_DIALOG__IMPORTING : i18nKeys.DQD_IMPORT_DIALOG__IMPORT)}
              onClick={onImport}
              block
              loading={importing}
              disabled={disabled}
            />
          </>
        )}
      </div>
    </Dialog>
  );
};

export default ResultsImportDialog;
