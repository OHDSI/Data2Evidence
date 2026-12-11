import FormHelperText from "@mui/material/FormHelperText";
import React, { FC, useCallback, useEffect, useRef, useState } from "react";
import { FileUpload, FileUploadItem } from "ui-react";
import {
  useDeleteNodeFileMutation,
  useDownloadNodeFileMutation,
  NodeStoredFileDto,
} from "~/features/flow/slices";
import {
  NODE_FILE_MESSAGES,
  bytesFromStorageSize,
  formatFileSize,
  saveBase64File,
} from "~/features/flow/containers/Node/NodeFileField/nodeFile";
import {
  UploadCancelledError,
  uploadNodeFileWithProgress,
} from "~/features/flow/containers/Node/NodeFileField/uploadWithProgress";

// A picked file that isn't stored (yet): still uploading, or couldn't be added.
interface PendingFile {
  id: number;
  name: string;
  size: number;
  status: "uploading" | "failed";
  progress: number;
  error?: string;
  abort?: AbortController;
}

export interface ScanDataCsvFilesProps {
  nodeId: string;
  // The CSVs stored on the node: exactly what a scan reads.
  storedFiles: NodeStoredFileDto[];
  // The stored files couldn't be listed.
  listFailed: boolean;
  // Lists the stored files again, after an upload or a delete.
  onStoredFilesChanged: () => void;
  // "Clear all" couldn't remove every file; the ones left are still listed.
  clearFailed?: boolean;
}

/**
 * The White Rabbit scan's CSV files (#3624): a drop zone for one or more files, and a card
 * per file. Files are stored on the node as soon as they are picked; the cards show what is
 * stored, which is what the scan reads (it scans every CSV on the node).
 */
export const ScanDataCsvFiles: FC<ScanDataCsvFilesProps> = ({
  nodeId,
  storedFiles,
  listFailed,
  onStoredFilesChanged,
  clearFailed,
}) => {
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [busyNames, setBusyNames] = useState<string[]>([]);
  // A failed remove or download, shown under the cards.
  const [fieldError, setFieldError] = useState<string | null>(null);
  const nextId = useRef(0);
  const [deleteFile] = useDeleteNodeFileMutation();
  const [downloadFile] = useDownloadNodeFileMutation();

  // Closing the dialog doesn't stop an upload in progress; the list shows it once stored.
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  const updatePending = useCallback((id: number, update: Partial<PendingFile> | null) => {
    if (!mounted.current) return;
    setPending((prev) =>
      update === null ? prev.filter((p) => p.id !== id) : prev.map((p) => (p.id === id ? { ...p, ...update } : p))
    );
  }, []);

  const upload = useCallback(
    async (file: File) => {
      const id = nextId.current++;
      const abort = new AbortController();
      setPending((prev) => [
        ...prev,
        { id, name: file.name, size: file.size, status: "uploading", progress: 0, abort },
      ]);
      try {
        await uploadNodeFileWithProgress(
          nodeId,
          file,
          (progress) => updatePending(id, { progress }),
          abort.signal
        );
        // Stored: its card now comes from the list.
        onStoredFilesChanged();
        updatePending(id, null);
      } catch (error) {
        if (error instanceof UploadCancelledError) {
          updatePending(id, null);
          return;
        }
        console.error("Scan data file upload failed:", error);
        updatePending(id, { status: "failed", error: NODE_FILE_MESSAGES.uploadFailed, abort: undefined });
      }
    },
    [nodeId, onStoredFilesChanged, updatePending]
  );

  const handleSelect = useCallback(
    (files: File[]) => {
      setFieldError(null);
      files.forEach((file) => upload(file));
    },
    [upload]
  );

  const handleRejected = useCallback((files: File[]) => {
    setFieldError(null);
    setPending((prev) => [
      ...prev,
      ...files.map((file) => ({
        id: nextId.current++,
        name: file.name,
        size: file.size,
        status: "failed" as const,
        progress: 0,
        error: NODE_FILE_MESSAGES.typeNotSupported("CSV"),
      })),
    ]);
  }, []);

  const handleDelete = useCallback(
    async (fileName: string) => {
      setFieldError(null);
      setBusyNames((prev) => [...prev, fileName]);
      try {
        await deleteFile({ nodeId, fileName }).unwrap();
        onStoredFilesChanged();
      } catch (error) {
        console.error("Scan data file remove failed:", error);
        setFieldError(NODE_FILE_MESSAGES.removeFailed);
      } finally {
        setBusyNames((prev) => prev.filter((n) => n !== fileName));
      }
    },
    [deleteFile, nodeId, onStoredFilesChanged]
  );

  const handleDownload = useCallback(
    async (fileName: string) => {
      setFieldError(null);
      try {
        const result = await downloadFile({ nodeId, fileName }).unwrap();
        // An empty file downloads as "", which is still a file.
        if (typeof result?.data !== "string") throw new Error("The download returned no file content");
        saveBase64File(fileName, result.data, result.contentType);
      } catch (error) {
        console.error("Scan data file download failed:", error);
        setFieldError(NODE_FILE_MESSAGES.downloadFailed);
      }
    },
    [downloadFile, nodeId]
  );

  return (
    <div className="scan-data-csv-files">
      <FileUpload
        density="compact"
        multiple
        accept=".csv"
        hint="Supported file types: CSV"
        onFilesSelected={handleSelect}
        onFilesRejected={handleRejected}
      />
      <div className="scan-data-csv-files__list">
        {storedFiles.map((file) => (
          <FileUploadItem
            key={`stored-${file.name}`}
            variant="card"
            name={file.name}
            size={formatFileSize(bytesFromStorageSize(file.size))}
            status="complete"
            statusText="Complete"
            onDownload={() => handleDownload(file.name)}
            onDelete={busyNames.includes(file.name) ? undefined : () => handleDelete(file.name)}
          />
        ))}
        {pending.map((file) =>
          file.status === "uploading" ? (
            <FileUploadItem
              key={`pending-${file.id}`}
              variant="card"
              name={file.name}
              size={formatFileSize(file.size)}
              status="uploading"
              // At 100% trex has the whole file and is storing it; that can't be cancelled.
              statusText={file.progress < 100 ? `Uploading ${file.progress}%` : "Processing"}
              onRemove={() => file.abort?.abort()}
              removeDisabled={file.progress >= 100}
            />
          ) : (
            <FileUploadItem
              key={`pending-${file.id}`}
              variant="card"
              // With several files the card names the file, so it's clear which one failed
              // (the single-file nodes say "Upload failed." instead).
              name={file.name}
              status="error"
              errorText={file.error}
              onDelete={() => updatePending(file.id, null)}
            />
          )
        )}
      </div>
      {listFailed && <FormHelperText error>{NODE_FILE_MESSAGES.listFailed}</FormHelperText>}
      {clearFailed && <FormHelperText error>{NODE_FILE_MESSAGES.removeFailed}</FormHelperText>}
      {fieldError && <FormHelperText error>{fieldError}</FormHelperText>}
    </div>
  );
};

export default ScanDataCsvFiles;
