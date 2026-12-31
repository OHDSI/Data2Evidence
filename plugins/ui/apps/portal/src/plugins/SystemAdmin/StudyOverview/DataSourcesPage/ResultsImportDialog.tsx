import React, { FC, useEffect, useRef } from "react";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { Button, Dialog } from "ui-react";
import { useFeedback, useTranslation } from "../../../../contexts";
import { getFileExtension, getFileSizeDisplay } from "../../../../utils";
// Same file field as the resource upload dialog, as in the design.
import "../DatasetResourcesDialog/DatasetResourceUploadConfirmDialog/DatasetResourceUploadConfirmDialog.scss";

export const RESULTS_FILE_NAME = /^[A-Za-z0-9 ._-]+$/;

/** An upload that is cancelled at any stage when its dialog closes before `finish`. */
export const useCancellableUpload = (cancelOnServer: (uploadId: string) => Promise<unknown>) => {
  const { getText, i18nKeys } = useTranslation();
  const { setFeedback } = useFeedback();
  // The browser makes the id, so an upload can be cancelled before the server answers.
  const upload = useRef<{ id: string; controller: AbortController }>();

  const start = () => {
    const controller = new AbortController();
    const id = crypto.randomUUID();
    upload.current = { id, controller };
    return { id, signal: controller.signal };
  };
  const finish = () => {
    upload.current = undefined;
  };
  // Aborting alone is not enough: the server may already have the whole file.
  const cancel = async () => {
    if (!upload.current) return;
    const { id, controller } = upload.current;
    finish();
    controller.abort();
    await cancelOnServer(id);
  };
  useEffect(
    () => () => {
      if (!upload.current) return;
      cancel().then(
        () =>
          setFeedback({
            type: "success",
            variant: "alert",
            autoClose: 5000,
            message: getText(i18nKeys.DQD_IMPORT_DIALOG__CANCELLED),
          }),
        () =>
          setFeedback({ type: "error", variant: "alert", message: getText(i18nKeys.DQD_IMPORT_DIALOG__CANCEL_FAILED) })
      );
    },
    []
  );

  return { start, finish, cancel };
};

interface ResultsImportDialogProps {
  title: string;
  files: File[];
  fileTestId: string;
  error?: string;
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
  importing,
  disabled,
  onImport,
  onRetry,
  onClose,
}) => {
  const { getText, i18nKeys } = useTranslation();

  return (
    <Dialog
      className="dataset-resource-upload-confirm-dialog"
      size="s"
      title={title}
      open
      onClose={onClose}
      banner={error ? { severity: "error", message: error } : undefined}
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
