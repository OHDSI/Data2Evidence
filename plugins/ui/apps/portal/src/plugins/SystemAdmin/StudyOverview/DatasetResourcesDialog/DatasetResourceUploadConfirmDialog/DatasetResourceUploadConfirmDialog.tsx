import React, { FC, useCallback, useEffect, useMemo, useState } from "react";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { Button, Dialog } from "ui-react";
import { api } from "../../../../../axios/api";
import { getFileSizeDisplay, getFileExtension } from "../../../../../utils";
import {
  checkResourceFile,
  formatFileTypeList,
  formatMaxFileSize,
  ResourceFileError,
} from "../../../../../utils/resourceUpload";
import { CloseDialogType, DatasetResource, Feedback, ResourceUploadConfig } from "../../../../../types";
import "./DatasetResourceUploadConfirmDialog.scss";
import { useTranslation } from "../../../../../contexts";

interface DatasetResourceUploadConfirmDialogProps {
  datasetId: string;
  file?: File;
  // Upload rules from the backend. When missing, the dialog skips its own
  // check and relies on the backend's.
  uploadConfig?: ResourceUploadConfig;
  open: boolean;
  onClose?: (type: CloseDialogType, resource?: DatasetResource) => void;
}

// Rule failures from the browser, plus the backend's malware scan results.
type FileError = ResourceFileError | "blocked" | "scan-unavailable";

// The API prefixes messages with the status code ("400 - ...").
const stripStatusPrefix = (message: unknown) => String(message).replace(/^\d{3} - /, "");

const DatasetResourceUploadConfirmDialog: FC<DatasetResourceUploadConfirmDialogProps> = ({
  datasetId,
  file,
  uploadConfig,
  open,
  onClose,
}) => {
  const { getText, i18nKeys, locale } = useTranslation();
  const [feedback, setFeedback] = useState<Feedback>({});
  const extension = getFileExtension(file?.name).toUpperCase();
  const [loading, setLoading] = useState(false);

  // Checked as soon as the file is picked, before Add: first the rules in the
  // browser, then (if they pass) the backend runs them again and scans the
  // file for malware without storing it.
  const [fileError, setFileError] = useState<FileError>();
  const [checkMessage, setCheckMessage] = useState<string>();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setFileError(undefined);
    setCheckMessage(undefined);
    setChecking(false);
    if (!file) return undefined;
    let cancelled = false;
    setChecking(true);

    const check = async () => {
      if (uploadConfig) {
        let ruleError: ResourceFileError | undefined;
        try {
          ruleError = await checkResourceFile(file, uploadConfig);
        } catch (error) {
          // The browser couldn't read the file (moved, deleted, or no
          // permission). Block Add, with the "damaged" message rather than
          // the backend catch's scanner message, which wouldn't fit.
          console.error("Failed to read file", error);
          ruleError = "corrupted";
        }
        if (cancelled || ruleError) {
          if (!cancelled) setFileError(ruleError);
          return;
        }
      }
      try {
        const { result } = await api.systemPortal.checkResource(datasetId, file);
        if (cancelled) return;
        if (result === "infected") setFileError("blocked");
        else if (result === "unavailable") setFileError("scan-unavailable");
      } catch (error: any) {
        if (cancelled) return;
        console.error("Failed to check file", error);
        // A rule the browser couldn't check (e.g. no config) comes back as a
        // message; anything else means the file couldn't be checked: fail closed.
        if (error?.data?.message) setCheckMessage(stripStatusPrefix(error.data.message));
        else setFileError("scan-unavailable");
      }
    };

    check().finally(() => {
      if (!cancelled) setChecking(false);
    });
    return () => {
      cancelled = true;
    };
  }, [datasetId, file, uploadConfig]);

  const validationError = useMemo(() => {
    if (checkMessage) return checkMessage;
    switch (fileError) {
      case "blocked":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_BLOCKED);
      case "scan-unavailable":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_SCAN_UNAVAILABLE);
    }
    if (!uploadConfig) return undefined;
    switch (fileError) {
      case "type":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_TYPE, [
          formatFileTypeList(uploadConfig.allowedExtensions, locale),
        ]);
      case "name":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_NAME);
      case "empty":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_EMPTY);
      case "corrupted":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_CORRUPTED);
      case "size":
        return getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_TOO_LARGE, [
          formatMaxFileSize(uploadConfig.maxFileSizeBytes),
        ]);
      default:
        return undefined;
    }
  }, [checkMessage, fileError, uploadConfig, getText, i18nKeys, locale]);

  // `storedName` is the name the backend stored the file under, which can
  // differ from the picked file's name (see addResource).
  const mapFileToResource = useCallback(
    (file: File, storedName?: string): DatasetResource => ({
      name: storedName || file.name,
      size: getFileSizeDisplay(file.size),
      type: getFileExtension(file.name).toUpperCase(),
    }),
    []
  );

  const handleClose = useCallback(
    async (type: CloseDialogType) => {
      setFeedback({});

      if (!file || type === "cancelled") {
        typeof onClose === "function" && onClose("cancelled");
        return;
      }

      if (type === "success") {
        try {
          setLoading(true);
          const stored = await api.systemPortal.addResource(datasetId, file);
          typeof onClose === "function" && onClose(type, mapFileToResource(file, stored?.fileName));
        } catch (error: any) {
          console.error(error);

          if (error.data?.message) {
            setFeedback({ type: "error", message: stripStatusPrefix(error.data.message) });
          } else {
            setFeedback({
              type: "error",
              message: getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR),
              description: getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ERROR_DESCRIPTION),
            });
          }
        } finally {
          setLoading(false);
        }
      }
    },
    [datasetId, file, onClose, setFeedback, mapFileToResource, getText]
  );

  // A failed check wins over an upload error. A generic upload error has a
  // title and a description; a backend message is shown on its own.
  const banner = validationError
    ? { severity: "error" as const, message: validationError }
    : feedback.message
    ? feedback.description
      ? { severity: "error" as const, title: feedback.message, message: feedback.description }
      : { severity: "error" as const, message: feedback.message }
    : undefined;

  return (
    <Dialog
      className="dataset-resource-upload-confirm-dialog"
      size="s"
      title={getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ADD_FILE)}
      open={open}
      busy={loading}
      onClose={() => handleClose("cancelled")}
      banner={banner}
      actions={
        <>
          <Button
            variant="secondary"
            block={!!validationError}
            disabled={loading}
            onClick={() => handleClose("cancelled")}
          >
            {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__CANCEL)}
          </Button>
          {/* A file that fails the check can only be cancelled. */}
          {!validationError && (
            <Button variant="primary" loading={loading || checking} onClick={() => handleClose("success")}>
              {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__ADD)}
            </Button>
          )}
        </>
      }
    >
      <div className="dataset-resource-upload-confirm-dialog__label">
        {getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__FILE)}
      </div>
      <div
        className={`dataset-resource-upload-confirm-dialog__file${
          validationError ? " dataset-resource-upload-confirm-dialog__file--error" : ""
        }`}
      >
        <DescriptionOutlinedIcon className="dataset-resource-upload-confirm-dialog__icon" fontSize="small" />
        <span className="dataset-resource-upload-confirm-dialog__name">
          {file?.name || getText(i18nKeys.DATASET_RESOURCE_UPLOAD_CONFIRM_DIALOG__UNTITLED)}
        </span>
        <span className="dataset-resource-upload-confirm-dialog__meta">{getFileSizeDisplay(file?.size ?? 0)}</span>
        <span className="dataset-resource-upload-confirm-dialog__meta">{extension}</span>
      </div>
    </Dialog>
  );
};

export default DatasetResourceUploadConfirmDialog;
