import React, { FC } from "react";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { Button, Dialog, type DialogBanner } from "ui-react";
import { useTranslation } from "../../../../contexts";
import { getFileExtension, getFileSizeDisplay } from "../../../../utils";
// Same file field as the resource upload dialog, as in the design.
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
  /** Adds "Try again" next to Dismiss after an error. */
  onRetry?: () => void;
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
  onRetry,
  onClose,
}) => {
  const { getText, i18nKeys } = useTranslation();

  const banner: DialogBanner | undefined = error
    ? { severity: "error", message: error }
    : info
    ? { severity: "info", message: info }
    : undefined;

  return (
    <Dialog
      className="dataset-resource-upload-confirm-dialog"
      size="s"
      title={title}
      open
      onClose={onClose}
      banner={banner}
      actions={
        // After an error the design offers only Dismiss, or also Try again when the upload failed.
        error ? (
          <>
            <Button variant="secondary" block onClick={onClose}>
              {getText(i18nKeys.DQD_IMPORT_DIALOG__DISMISS)}
            </Button>
            {onRetry && (
              <Button variant="primary" block onClick={onRetry}>
                {getText(i18nKeys.DQD_IMPORT_DIALOG__TRY_AGAIN)}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL)}
            </Button>
            <Button variant="primary" loading={importing} disabled={disabled} onClick={onImport}>
              {getText(importing ? i18nKeys.DQD_IMPORT_DIALOG__IMPORTING : i18nKeys.DQD_IMPORT_DIALOG__IMPORT)}
            </Button>
          </>
        )
      }
    >
      <div className="dataset-resource-upload-confirm-dialog__label">
        {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__FILE)}
      </div>
      {files.map((file, index) => (
        <div
          key={index}
          data-testid={fileTestId}
          style={{ marginTop: index ? 8 : 0 }}
          className={`dataset-resource-upload-confirm-dialog__file${
            error ? " dataset-resource-upload-confirm-dialog__file--error" : ""
          }`}
        >
          <DescriptionOutlinedIcon className="dataset-resource-upload-confirm-dialog__icon" fontSize="small" />
          <span className="dataset-resource-upload-confirm-dialog__name">{file.name}</span>
          <span className="dataset-resource-upload-confirm-dialog__meta">{getFileSizeDisplay(file.size)}</span>
          <span className="dataset-resource-upload-confirm-dialog__meta">
            {getFileExtension(file.name).toUpperCase()}
          </span>
        </div>
      ))}
    </Dialog>
  );
};

export default ResultsImportDialog;
