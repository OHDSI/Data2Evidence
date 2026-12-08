import FormHelperText from "@mui/material/FormHelperText";
import React, { ReactNode, useCallback, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { FileUpload, FileUploadItem } from "ui-react";
import {
  markStatusAsSaved,
  selectEdges,
  selectNodeById,
  setNode,
} from "~/features/flow/reducers";
import { selectFlowNodes } from "~/features/flow/selectors";
import {
  dataflowApiSlice,
  useDeleteNodeFileMutation,
  useDownloadNodeFileMutation,
  useGetLatestDataflowByIdQuery,
  useSaveDataflowMutation,
} from "~/features/flow/slices/dataflow-slice";
import { NodeDataState, NodeState, SaveDataflowDto } from "~/features/flow/types";
import { RootState, dispatch } from "~/store";
import { NODE_FILE_MESSAGES, formatFileSize, saveBase64File } from "./nodeFile";
import { UploadCancelledError, uploadNodeFileWithProgress } from "./uploadWithProgress";

export interface NodeFileData extends NodeDataState {
  /** Stored file name; empty when the node has no file. */
  file: string;
  /** Size in bytes. Absent for nodes saved before #3624. */
  fileSize?: number;
}

export interface NodeFileFieldProps<TData extends NodeFileData> {
  nodeId: string;
  /** The drawer's form. It is saved with the node on upload and remove, as before #3624. */
  formData: TData;
  onFormDataChange: (updates: Partial<TData>) => void;
  /** e.g. ".csv". Omit to accept any file type. */
  accept?: string;
  /** Shown in the hint and the wrong-type message, e.g. "CSV" or "Any". */
  supportedTypes: string;
  /** Revision comment for the auto-save after an upload or remove. */
  autoSaveComment: string;
}

type Busy = "upload" | "remove" | null;

/**
 * The File Uploader for a node's single file (#3624): browse or drop, show the
 * stored file with its size, replace, remove and download.
 *
 * Upload and remove take effect straight away and auto-save the flow, the way
 * the CSV and File nodes already saved after an upload.
 */
export function NodeFileField<TData extends NodeFileData>({
  nodeId,
  formData,
  onFormDataChange,
  accept,
  supportedTypes,
  autoSaveComment,
}: NodeFileFieldProps<TData>) {
  const [busy, setBusy] = useState<Busy>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  // Percentage of the file sent to trex. It stays at 100 until storing finishes.
  const [progress, setProgress] = useState(0);
  // Cancels the upload in progress (the uploading row's "×").
  const uploadAbort = useRef<AbortController | null>(null);
  // A file that couldn't be added (wrong type or failed upload), shown as an error row.
  const [rejected, setRejected] = useState<{ name: string; message: string } | null>(null);
  // A failed remove or download, shown under the uploader.
  const [fieldError, setFieldError] = useState<string | null>(null);

  const [deleteFile] = useDeleteNodeFileMutation();
  const [downloadFile] = useDownloadNodeFileMutation();
  const [saveDataflow] = useSaveDataflowMutation();

  const dataflowId = useSelector((state: RootState) => state.flow.dataflowId);
  const nodes = useSelector(selectFlowNodes);
  const edges = useSelector(selectEdges);
  const nodeState = useSelector((state: RootState) => selectNodeById(state, nodeId));
  const { data: dataflow } = useGetLatestDataflowByIdQuery(dataflowId, {
    skip: !dataflowId,
  });

  const saveNode = useCallback(
    async (data: TData) => {
      const updatedNode: NodeState<TData> = { ...nodeState, data };
      dispatch(setNode(updatedNode));

      const dataflowData: SaveDataflowDto = {
        id: dataflowId,
        name: dataflow?.canvas?.name,
        dataflow: {
          ...dataflow?.flow,
          nodes: nodes.map((n) => (n.id === nodeId ? updatedNode : n)),
          edges,
          comment: autoSaveComment,
        },
      };
      await saveDataflow(dataflowData);
      dispatch(markStatusAsSaved());
    },
    [nodeState, dataflowId, dataflow, nodes, edges, nodeId, autoSaveComment, saveDataflow]
  );

  const handleSelect = useCallback(
    async (file: File) => {
      setBusy("upload");
      setPendingFile(file);
      setProgress(0);
      setRejected(null);
      setFieldError(null);
      const abort = new AbortController();
      uploadAbort.current = abort;

      try {
        await uploadNodeFileWithProgress(nodeId, file, setProgress, abort.signal);
        // What the uploadNodeFile mutation did after an upload.
        dispatch(dataflowApiSlice.util.invalidateTags([{ type: "Dataflow", id: "LIST" }]));
      } catch (error) {
        uploadAbort.current = null;
        if (error instanceof UploadCancelledError) {
          // The user cancelled: nothing was stored and the node keeps its file.
          setBusy(null);
          setPendingFile(null);
          return;
        }
        console.error("Node file upload failed:", error);
        setRejected({ name: file.name, message: NODE_FILE_MESSAGES.uploadFailed });
        setBusy(null);
        setPendingFile(null);
        return;
      }

      uploadAbort.current = null;
      // The new file is stored, so it's now safe to switch to it and drop the old one.
      const previousFile = formData.file;
      const updates = { file: file.name, fileSize: file.size } as Partial<TData>;
      onFormDataChange(updates);
      try {
        await saveNode({ ...formData, ...updates });
      } finally {
        setBusy(null);
        setPendingFile(null);
      }

      // A file with the same name was overwritten by the upload, so only delete
      // a differently named previous file. If that fails the node no longer
      // refers to it, so the user isn't affected; just log it.
      if (previousFile && previousFile !== file.name) {
        try {
          await deleteFile({ nodeId, fileName: previousFile }).unwrap();
        } catch (error) {
          console.error(`Could not delete the replaced node file ${previousFile}:`, error);
        }
      }
    },
    [formData, nodeId, onFormDataChange, saveNode, deleteFile]
  );

  const handleRemove = useCallback(async () => {
    if (!formData.file) return;
    setBusy("remove");
    setRejected(null);
    setFieldError(null);
    try {
      await deleteFile({ nodeId, fileName: formData.file }).unwrap();
    } catch (error) {
      console.error("Node file remove failed:", error);
      setFieldError(NODE_FILE_MESSAGES.removeFailed);
      setBusy(null);
      return;
    }

    const updates = { file: "", fileSize: undefined } as Partial<TData>;
    onFormDataChange(updates);
    try {
      await saveNode({ ...formData, ...updates });
    } finally {
      setBusy(null);
    }
  }, [formData, nodeId, onFormDataChange, saveNode, deleteFile]);

  const handleDownload = useCallback(async () => {
    if (!formData.file) return;
    setFieldError(null);
    try {
      const result = await downloadFile({ nodeId, fileName: formData.file }).unwrap();
      if (!result?.data) throw new Error("The download returned no file content");
      saveBase64File(formData.file, result.data, result.contentType);
    } catch (error) {
      console.error("Node file download failed:", error);
      setFieldError(NODE_FILE_MESSAGES.downloadFailed);
    }
  }, [formData.file, nodeId, downloadFile]);

  const handleRejected = useCallback(
    (files: File[]) => {
      setFieldError(null);
      setRejected({
        name: files[0].name,
        message: NODE_FILE_MESSAGES.typeNotSupported(supportedTypes),
      });
    },
    [supportedTypes]
  );

  const items: ReactNode[] = [];
  if (busy === "upload" && pendingFile) {
    items.push(
      <FileUploadItem
        key="pending"
        name={pendingFile.name}
        size={formatFileSize(pendingFile.size)}
        status="uploading"
        // At 100% trex has the whole file and is storing it. That can't be
        // cancelled, so the row says "Processing" and the "×" is greyed out.
        statusText={progress < 100 ? `Uploading ${progress}%` : "Processing"}
        onRemove={() => uploadAbort.current?.abort()}
        removeDisabled={progress >= 100}
      />
    );
  } else if (formData.file) {
    items.push(
      <FileUploadItem
        key="stored"
        name={formData.file}
        size={formatFileSize(formData.fileSize)}
        status="complete"
        onDownload={handleDownload}
        onDelete={busy ? undefined : handleRemove}
      />
    );
  }
  if (rejected) {
    items.push(
      <FileUploadItem
        key="rejected"
        name={rejected.name}
        status="error"
        errorText={rejected.message}
        onDelete={() => setRejected(null)}
      />
    );
  }

  return (
    <>
      <FileUpload
        density="compact"
        accept={accept}
        hint={`Supported file types: ${supportedTypes}`}
        disabled={busy !== null}
        onFilesSelected={(files) => handleSelect(files[0])}
        onFilesRejected={handleRejected}
      >
        {items.length ? items : null}
      </FileUpload>
      {fieldError && <FormHelperText error>{fieldError}</FormHelperText>}
    </>
  );
}

export default NodeFileField;
