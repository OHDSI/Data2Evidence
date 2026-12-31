import React, { FC, useState } from "react";
import { api } from "../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../contexts";
import { useResourceUploadConfig } from "../../../../hooks";
import { Study } from "../../../../types";
import { getFileExtension } from "../../../../utils";
import { formatMaxFileSize } from "../../../../utils/resourceUpload";
import { withNames } from "../../../../utils/withNames";
import ResultsImportDialog, { RESULTS_FILE_NAME, useCancellableUpload } from "./ResultsImportDialog";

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
  const upload = useCancellableUpload((id) => api.dataflow.cancelDataQualityUpload(dataset.id, id));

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
    const { id, signal } = upload.start();
    setServerError(undefined);
    setLoading(true);
    try {
      await api.dataflow.uploadDataQuality(dataset.id, file, id, signal);
      upload.finish();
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
      if (signal.aborted) return;
      const code = err?.data?.code;
      const refused = SERVER_ERRORS.includes(code);
      // Without a clear refusal the server may still store the file.
      if (refused) upload.finish();
      else upload.cancel().catch(() => undefined);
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
