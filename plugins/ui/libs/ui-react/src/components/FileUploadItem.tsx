import { Spinner } from "./Spinner";
import IconButton from "@mui/material/IconButton";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import FileDownloadOutlinedIcon from "@mui/icons-material/FileDownloadOutlined";
import clsx from "clsx";
import "./FileUploadItem.scss";

export type FileUploadStatus = "default" | "uploading" | "complete" | "error";

export interface FileUploadItemProps {
  name: string;
  /** Pre-formatted, e.g. "100 kB". */
  size?: string;
  status?: FileUploadStatus;
  /** Trailing status text after the size, e.g. "Uploading 45%", "Complete". */
  statusText?: string;
  /** Error description shown in place of size/status, e.g. "File too large (max. 3 MB)". */
  errorText?: string;
  onRemove?: () => void;
  /**
   * Shows the remove "×" greyed out, e.g. once an upload can no longer be
   * cancelled because the server is already storing the file.
   */
  removeDisabled?: boolean;
  onDelete?: () => void;
  /** Shows a download action for a file that is stored (default or complete). */
  onDownload?: () => void;
  className?: string;
}

export function FileUploadItem({
  name,
  size,
  status = "default",
  statusText,
  errorText,
  onRemove,
  removeDisabled = false,
  onDelete,
  onDownload,
  className,
}: FileUploadItemProps) {
  const isError = status === "error";

  const meta =
    isError && errorText
      ? `${errorText}${statusText ? ` · ${statusText}` : ""}`
      : [size, statusText].filter(Boolean).join(" · ");

  return (
    <div
      className={clsx(
        "d2e-file-item",
        `d2e-file-item--${status}`,
        className,
      )}
    >
      <InsertDriveFileOutlinedIcon className="d2e-file-item__icon" />
      <div className="d2e-file-item__body">
        {/* The name is cut off with an ellipsis; the title shows it in full on hover. */}
        <span className="d2e-file-item__name" title={name}>
          {name}
        </span>
        {meta ? <span className="d2e-file-item__meta">{meta}</span> : null}
      </div>
      <div className="d2e-file-item__actions">
        {status === "uploading" ? (
          <Spinner size={20} className="d2e-file-item__spinner" />
        ) : null}
        {status === "complete" ? (
          <CheckCircleIcon className="d2e-file-item__check" />
        ) : null}
        {(status === "default" || status === "complete") && onDownload ? (
          <IconButton size="small" aria-label="Download file" onClick={onDownload}>
            <FileDownloadOutlinedIcon fontSize="small" />
          </IconButton>
        ) : null}
        {(status === "complete" || status === "error") && onDelete ? (
          <IconButton size="small" aria-label="Delete file" onClick={onDelete}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        ) : null}
        {(status === "default" || status === "uploading") && onRemove ? (
          <IconButton
            size="small"
            aria-label="Remove file"
            disabled={removeDisabled}
            onClick={onRemove}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}

export default FileUploadItem;
