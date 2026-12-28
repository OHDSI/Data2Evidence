import React, { FC, useEffect, useRef, useState } from "react";
import { api } from "../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../contexts";
import { useResourceUploadConfig } from "../../../../hooks";
import { Study } from "../../../../types";
import { getFileExtension } from "../../../../utils";
import { formatMaxFileSize } from "../../../../utils/resourceUpload";
import { withNames } from "../../../../utils/withNames";
import { isNoCdmDataSource } from "./dataSourceActions";
import ResultsImportDialog, { RESULTS_FILE_NAME } from "./ResultsImportDialog";

const SERVER_ERRORS = [
  "type",
  "size",
  "unpacked-size",
  "empty",
  "name",
  "corrupt",
  "invalid",
  "missing",
  "blocked",
  "scan-unavailable",
  "unsupported",
  "no-vocabulary",
  "busy",
] as const;
type ImportError = (typeof SERVER_ERRORS)[number] | "failed" | "load-failed";

const POLL_MS = 3000;
const MAX_FAILED_POLLS = 5;
const FAILED_STATES = ["FAILED", "CRASHED", "CANCELLED", "CANCELLING"];
const MIME_TYPES: Record<string, string[]> = {
  // Windows reports a CSV as an Excel file.
  csv: ["", "text/csv", "application/csv", "text/plain", "application/vnd.ms-excel"],
  zip: ["", "application/zip", "application/x-zip-compressed", "application/octet-stream"],
};
const extensionOf = (file: File) => getFileExtension(file.name).toLowerCase();

// The design's browser checks, in its order; the server checks the same again.
export const checkDataCharacterizationFiles = (files: File[], maxTotalBytes?: number): ImportError | undefined => {
  if (
    files.length > 3 ||
    files.some((file) => !MIME_TYPES[extensionOf(file)]?.includes(file.type)) ||
    (files.length > 1 && files.some((file) => extensionOf(file) === "zip"))
  ) {
    return "type";
  }
  if (maxTotalBytes !== undefined && files.reduce((total, file) => total + file.size, 0) > maxTotalBytes) return "size";
  if (files.some((file) => file.size === 0)) return "empty";
  if (files.some((file) => !RESULTS_FILE_NAME.test(file.name))) return "name";
  return undefined;
};

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** Waits until the run that loads the files is over; true when it succeeded. */
const waitForLoad = async (flowRunId: string, signal: AbortSignal): Promise<boolean> => {
  let failedPolls = 0;
  while (!signal.aborted) {
    await wait(POLL_MS, signal);
    if (signal.aborted) break;
    try {
      const run = await api.dataflow.getFlowRunState(flowRunId);
      failedPolls = 0;
      const state = run?.state?.type ?? run?.state_type;
      if (state === "COMPLETED") return true;
      if (FAILED_STATES.includes(state)) return false;
    } catch (error) {
      if (++failedPolls >= MAX_FAILED_POLLS) throw error;
    }
  }
  return false;
};

interface DataCharacterizationImportDialogProps {
  dataset: Study;
  files: File[];
  onClose: () => void;
}

const DataCharacterizationImportDialog: FC<DataCharacterizationImportDialogProps> = ({ dataset, files, onClose }) => {
  const { getText, i18nKeys } = useTranslation();
  const { setFeedback } = useFeedback();
  const [uploadConfig, loadingConfig] = useResourceUploadConfig();
  const [step, setStep] = useState<"idle" | "uploading" | "loading">("idle");
  const [serverError, setServerError] = useState<ImportError>();
  const [missingTables, setMissingTables] = useState<string[]>([]);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  const maxFileSizeBytes = uploadConfig?.maxFileSizeBytes;
  const error = checkDataCharacterizationFiles(files, maxFileSizeBytes) ?? serverError;
  const messages: Record<ImportError, string> = {
    type: getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_TYPE),
    size: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_SIZE, [formatMaxFileSize(maxFileSizeBytes ?? 0)]),
    "unpacked-size": getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_UNPACKED_SIZE),
    empty: getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_EMPTY),
    name: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_NAME),
    corrupt: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_CORRUPTED),
    invalid: getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_INVALID),
    missing: getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_MISSING, [missingTables.join(", ")]),
    blocked: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_BLOCKED),
    "scan-unavailable": getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_SCAN_UNAVAILABLE),
    unsupported: getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_UNSUPPORTED),
    "no-vocabulary": getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_NO_VOCABULARY),
    busy: getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_BUSY),
    failed: getText(i18nKeys.DQD_IMPORT_DIALOG__ERROR_FAILED),
    "load-failed": getText(i18nKeys.DC_IMPORT_DIALOG__ERROR_LOAD_FAILED),
  };
  // With a CDM the upload goes where a data characterization run writes.
  const replacesRun = !isNoCdmDataSource(dataset);
  const info =
    step === "loading"
      ? getText(i18nKeys.DC_IMPORT_DIALOG__LOADING)
      : replacesRun
      ? getText(i18nKeys.DC_IMPORT_DIALOG__REPLACES_RUN)
      : undefined;

  const handleImport = async () => {
    const { signal } = (request.current = new AbortController());
    setStep("uploading");
    let failure: ImportError = "failed";
    try {
      const { flowRunId } = await api.dataflow.uploadDataCharacterization(dataset.id, files, signal);
      if (signal.aborted) return;
      failure = "load-failed";
      setStep("loading");
      const loaded = await waitForLoad(flowRunId, signal);
      if (signal.aborted) return;
      if (!loaded) {
        setServerError(failure);
        return;
      }
      setFeedback({
        type: "success",
        variant: "alert",
        autoClose: 5000,
        richMessage: withNames(getText(i18nKeys.DC_IMPORT_DIALOG__SUCCESS), [
          { bold: dataset.studyDetail?.name || dataset.id },
        ]),
      });
      onClose();
    } catch (err: any) {
      if (signal.aborted) return;
      const code = err?.data?.code;
      setMissingTables(err?.data?.missing ?? []);
      setServerError(SERVER_ERRORS.includes(code) ? code : failure);
    }
  };

  return (
    <ResultsImportDialog
      title={getText(i18nKeys.DC_IMPORT_DIALOG__TITLE)}
      files={files}
      fileTestId="dc-import-file"
      error={error && messages[error]}
      info={info}
      importing={step !== "idle"}
      disabled={loadingConfig}
      onImport={handleImport}
      onClose={onClose}
    />
  );
};

export default DataCharacterizationImportDialog;
