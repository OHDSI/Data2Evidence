import React, { FC, useEffect, useRef, useState } from "react";
import { api } from "../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../contexts";
import { useResourceUploadConfig } from "../../../../hooks";
import { Study } from "../../../../types";
import { getFileExtension } from "../../../../utils";
import { formatMaxFileSize } from "../../../../utils/resourceUpload";
import { withNames } from "../../../../utils/withNames";
import ResultsImportDialog, { RESULTS_FILE_NAME } from "./ResultsImportDialog";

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

// The design's browser checks, in its order; the server checks the same again.
export const checkDataQualityFile = (file: File, maxFileSizeBytes?: number): ImportError | undefined => {
  if (getFileExtension(file.name).toLowerCase() !== "json" || !["", "application/json"].includes(file.type)) return "type";
  if (maxFileSizeBytes !== undefined && file.size > maxFileSizeBytes) return "size";
  if (file.size === 0) return "empty";
  if (!RESULTS_FILE_NAME.test(file.name)) return "name";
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
    <ResultsImportDialog
      title={getText(i18nKeys.DQD_IMPORT_DIALOG__TITLE)}
      files={[file]}
      fileTestId="dqd-import-file"
      error={error && messages[error]}
      importing={loading}
      disabled={loadingConfig}
      onImport={handleImport}
      onClose={onClose}
      onRetry={error === "failed" ? handleImport : undefined}
    />
  );
};

export default DataQualityImportDialog;
