import React, { FC, useEffect, useRef, useState } from "react";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { Button, Dialog } from "ui-react";
import { api } from "../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../contexts";
import { useResourceUploadConfig } from "../../../../hooks";
import { Study } from "../../../../types";
import { getFileExtension, getFileSizeDisplay } from "../../../../utils";
import { formatMaxFileSize } from "../../../../utils/resourceUpload";
import { withNames } from "../../../../utils/withNames";
// Same file field as the resource upload dialog, as in the design.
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
  // The browser makes the id, so an upload can be cancelled before the server answers.
  const upload = useRef<{ id: string; controller: AbortController }>();

  // Aborting alone is not enough: the server may already have the whole file.
  const cancelUpload = async () => {
    if (!upload.current) return;
    const { id, controller } = upload.current;
    upload.current = undefined;
    controller.abort();
    await api.dataflow.cancelDataQualityUpload(dataset.id, id);
  };
  // Closing the dialog before the import finishes cancels it.
  useEffect(
    () => () => {
      if (!upload.current) return;
      cancelUpload().then(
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
    const controller = new AbortController();
    const id = crypto.randomUUID();
    upload.current = { id, controller };
    setServerError(undefined);
    setLoading(true);
    try {
      await api.dataflow.uploadDataQuality(dataset.id, file, id, controller.signal);
      upload.current = undefined;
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
      const refused = SERVER_ERRORS.includes(code);
      // Without a clear refusal the server may still store the file.
      if (refused) upload.current = undefined;
      else cancelUpload().catch(() => undefined);
      setServerError(refused ? code : "failed");
      setLoading(false);
    }
  };

  return (
    <Dialog
      className="dataset-resource-upload-confirm-dialog"
      size="s"
      title={getText(i18nKeys.DQD_IMPORT_DIALOG__TITLE)}
      open
      onClose={onClose}
      banner={error && { severity: "error", message: messages[error] }}
      actions={
        // After an error the design offers only Dismiss, or also Try again when the upload failed.
        error ? (
          <>
            <Button variant="secondary" block onClick={onClose}>
              {getText(i18nKeys.DQD_IMPORT_DIALOG__DISMISS)}
            </Button>
            {error === "failed" && (
              <Button variant="primary" block onClick={handleImport}>
                {getText(i18nKeys.DQD_IMPORT_DIALOG__TRY_AGAIN)}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL)}
            </Button>
            <Button variant="primary" loading={loading} disabled={loadingConfig} onClick={handleImport}>
              {getText(loading ? i18nKeys.DQD_IMPORT_DIALOG__IMPORTING : i18nKeys.DQD_IMPORT_DIALOG__IMPORT)}
            </Button>
          </>
        )
      }
    >
      <div className="dataset-resource-upload-confirm-dialog__label">
        {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__FILE)}
      </div>
      <div
        data-testid="dqd-import-file"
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
    </Dialog>
  );
};

export default DataQualityImportDialog;
