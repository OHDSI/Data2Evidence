import React, { FC, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  FormControl,
  FormHelperText,
  IconButton,
  MenuItem,
  Select,
  SelectChangeEvent,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import LinkOffOutlinedIcon from "@mui/icons-material/LinkOffOutlined";
import { Checkbox } from "@portal/components";
import { FileUpload, FileUploadItem } from "ui-react";
import { ConceptMappingContext, ConceptMappingDispatchContext } from "../Context/ConceptMappingContext";
import { DispatchType, ACTION_TYPES } from "../Context/reducers";
import { useTranslation } from "../hooks";
import { i18nKeys } from "../Context/state";
import { api } from "../axios/api";
import { EmptyCsvFileError, formatFileSize, readCsvFile, saveBase64File } from "../utils/sourceFile";
import { buildCsvSourceData, buildNodeSourceData, extractColumns, sourceDataToCsvData } from "../source/source-adapter";
import { AutoSaveResult, SourceData, SourceNodeDTO } from "../types/source";
import { Study } from "../types";
import "./Step1Source.scss";

// A CSV upload goes through 3 states in the UI (#3624): "uploading" (the file is being read in
// the browser and its original stored on the node), "success" (both done - a source has been
// set) and "failed" (unsupported type, unreadable file or failed upload - no source is set, so
// Step 1 stays gated). Each state is a card that takes the drop zone's place. Kept local to this
// component: it's purely presentational card state, not something downstream steps or a
// reopened drawer need beyond what's already rehydrated from wizard.sourceData below.
// Why a picked CSV couldn't become the source; picks the message on the error card.
type FailedStep = "read" | "empty" | "upload" | "too-large";

interface CsvUploadState {
  name: string;
  size: number;
  status: "uploading" | "success" | "failed";
  // Percentage of the file sent while uploading; at 100% the server is storing it.
  progress?: number;
  error?: string;
  // Shown after the error as "<error> · <errorStatus>" (only the too-large card has it).
  errorStatus?: string;
  // The original file is stored on the node, so it can be downloaded (absent for older nodes).
  stored?: boolean;
}

interface Step1SourceProps {
  sourceNode?: SourceNodeDTO;
  datasets: Study[];
  onResetDownstream: () => void;
  // Removes the incoming canvas edge from the connected upstream node (wired up by the flow
  // app's ConceptMappingDrawer). Undefined in hosts that don't support it (e.g. this app's
  // own local dev harness) - the unlink icon then renders but does nothing, same as before.
  onDisconnectSource?: () => void;
  // The node the original CSV is stored on. Without it (e.g. the local dev harness) the file
  // is only read in the browser, as before #3624.
  nodeId?: string;
  // Asks for the dataflow to be saved once the source is the given one (#3624): the new
  // CSV source after an upload, or null after a delete. Resolves to how the save went.
  onRequestAutoSave?: (expectedSource: SourceData | null) => Promise<AutoSaveResult>;
}

// Structural equality for the subset of SourceData that a connected node can produce
// (columns + nodeMeta). Used to detect a genuine source change vs. a no-op remount
// (e.g. reopening the drawer for a node that was already connected last session).
function isSameNodeSourceData(current: SourceData | null, intended: SourceData): boolean {
  if (!current || current.type !== intended.type) return false;
  if (current.columns.length !== intended.columns.length) return false;
  if (current.columns.some((c, i) => c !== intended.columns[i])) return false;
  const a = current.nodeMeta;
  const b = intended.nodeMeta;
  if (!a || !b) return a === b;
  return a.name === b.name && a.type === b.type && a.description === b.description;
}

// Same connected node, by identity (name + type) - used to tell whether persisted
// SourceData in context belongs to the currently-connected node (a reopen) vs. a
// different one (a genuine reconnect).
function isSameConnectedNode(nodeMeta: SourceData["nodeMeta"], sourceNode: SourceNodeDTO): boolean {
  return !!nodeMeta && nodeMeta.name === sourceNode.name && nodeMeta.type === sourceNode.type;
}

// Whether the SourceData already in context was produced by the given (currently
// connected) node - i.e. this is a reopen/remount of the same node, not a fresh
// connection or a reconnect to a different one.
function matchesPersistedNode(sourceNode: SourceNodeDTO | undefined, sourceData: SourceData | null): boolean {
  return !!sourceNode && sourceData?.type === "node" && isSameConnectedNode(sourceData.nodeMeta, sourceNode);
}

// Friendly display names for the raw reactflow node types a source can be connected to.
// Anything not listed here (future node types) falls back to the raw type string.
const NODE_TYPE_LABELS: Record<string, string> = {
  sql_node: "Database query node",
  py2table_node: "Python to table node",
};

function friendlyNodeType(type: string): string {
  return NODE_TYPE_LABELS[type] ?? type;
}

export const Step1Source: FC<Step1SourceProps> = ({
  sourceNode,
  datasets,
  onResetDownstream,
  onDisconnectSource,
  nodeId,
  onRequestAutoSave,
}) => {
  const { getText } = useTranslation();
  const state = useContext(ConceptMappingContext);
  const dispatch = useContext<React.Dispatch<DispatchType>>(ConceptMappingDispatchContext);
  const nodeColumns = useMemo(() => (sourceNode ? extractColumns(sourceNode) : null), [sourceNode]);
  // The dataset endpoint returns datasets in creation order; the dropdown lists them A-Z so a
  // user can find one by name. Datasets without a name sort last rather than throwing.
  const sortedDatasets = useMemo(
    () =>
      [...datasets].sort((a, b) =>
        (a.studyDetail?.name ?? "").localeCompare(b.studyDetail?.name ?? "", undefined, { sensitivity: "base" })
      ),
    [datasets]
  );

  // Set the wizard source AND bridge its rows into csvData so Step 3's MappingTable,
  // auto-populate and Save (which all read conceptMappingState.csvData.data) have real
  // rows. Callers MUST have already run onResetDownstream() (which clears csvData) so this
  // population is not immediately wiped. Only CSV sources carry rows client-side; node
  // sources have columns only (their output rows require backend execution, out of scope),
  // so for a node source csvData.data stays empty and Step 3 shows no rows - a known,
  // accepted limitation, not something to fabricate.
  const applySource = (source: SourceData) => {
    dispatch({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: source });
    if (source.rows && source.rows.length > 0) {
      dispatch({ type: ACTION_TYPES.SET_INITAL_DATA, payload: sourceDataToCsvData(source) });
    }
  };
  // On first mount, if context already holds SourceData for this exact connected node (a
  // reopen of the drawer, not a fresh connection), rehydrate the manual-columns text from
  // it instead of starting blank - otherwise the effect below would see `columns: []` and
  // wrongly treat an unchanged manual-columns node as a genuine change (fix for task-7
  // review finding 1, manual-columns residual). Read via the initializer form so this only
  // runs once, against the context value present at mount.
  const [manualColumns, setManualColumns] = useState<string>(() =>
    matchesPersistedNode(sourceNode, state.wizard.sourceData) && state.wizard.sourceData?.type === "node"
      ? state.wizard.sourceData.columns.join(", ")
      : ""
  );
  // Tracks the previously-seen connected node's identity (across renders, not across
  // remounts) so a genuine reconnect - to a *different* node - can be told apart from
  // this same node re-rendering, and so stale manually-typed columns from a prior node
  // are never carried over onto a new one (fix for task-7 review finding 2). Seeded to the
  // current node's key (rather than null) when context already matches it on mount, so the
  // very first effect pass below doesn't mistake this reopen for a new connection and clobber
  // the manualColumns just rehydrated above.
  const prevNodeKeyRef = useRef<string | null>(
    matchesPersistedNode(sourceNode, state.wizard.sourceData) && sourceNode
      ? `${sourceNode.type}::${sourceNode.name}`
      : null
  );

  // Node source: (re)build SourceData only when the connected node's derived SourceData
  // actually differs from what's already in context. Guarding on "did the intended value
  // change" - rather than firing unconditionally on every mount/re-render while a node is
  // connected - is what stops re-opening the drawer for an already-connected node from
  // wiping out downstream column-mapping/concept work (fix for task-7 review finding 1).
  // NOTE: state.wizard.sourceData / dispatch / onResetDownstream are deliberately excluded
  // from the dependency array below (see task-7 report) to avoid re-running this effect -
  // and re-clearing downstream state - on every render triggered by the dispatch itself.
  useEffect(() => {
    if (!sourceNode) {
      prevNodeKeyRef.current = null;
      // Consistency fix: the source node can disappear out from under us - the unlink icon
      // below, or the user deleting the canvas edge while this drawer is open - leaving
      // wizard.sourceData pointed at a node that's no longer connected (Next would stay
      // wrongly enabled). Clear it once on that transition. Reading state.wizard.sourceType
      // here (rather than adding it as a dependency) is deliberate: this effect only re-runs
      // when sourceNode/nodeColumns/manualColumns change, so clearing sourceType to null
      // doesn't retrigger it - no loop.
      if (state.wizard.sourceType === "node") {
        onResetDownstream();
        dispatch({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
      }
      return;
    }

    const nodeKey = `${sourceNode.type}::${sourceNode.name}`;
    const isNewNode = prevNodeKeyRef.current !== nodeKey;
    prevNodeKeyRef.current = nodeKey;

    // Manually-typed columns belong to whichever node was connected when they were typed;
    // never reuse them for a different node's SourceData computation.
    const effectiveManualColumns = isNewNode ? "" : manualColumns;
    if (isNewNode && manualColumns !== "") {
      setManualColumns("");
    }

    const intended: SourceData =
      nodeColumns && nodeColumns.length > 0
        ? buildNodeSourceData(sourceNode)
        : {
            type: "node",
            columns: effectiveManualColumns
              .split(",")
              .map((c) => c.trim())
              .filter(Boolean),
            nodeMeta: { name: sourceNode.name, type: sourceNode.type, description: sourceNode.description },
          };

    if (isSameNodeSourceData(state.wizard.sourceData, intended)) {
      return;
    }

    onResetDownstream();
    applySource(intended);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceNode, nodeColumns, manualColumns]);

  // Rehydrate the CSV upload card for an already-uploaded CSV source so it doesn't fall back
  // to the empty dropzone. The lazy init covers a back-nav remount (sourceData already present,
  // no flash); the effect below covers a fresh drawer open, where Step 1 mounts BEFORE the
  // parent's rehydrate populates wizard.sourceData - without it, the card only appeared after
  // navigating away and back. `name`/`size` come from the persisted SourceData.
  const [csvUpload, setCsvUpload] = useState<CsvUploadState | null>(() =>
    state.wizard.sourceData?.type === "csv"
      ? {
          name: state.wizard.sourceData.name ?? "",
          size: state.wizard.sourceData.size ?? 0,
          status: "success",
          stored: !!state.wizard.sourceData.stored,
        }
      : null
  );
  // A failed remove or download, shown under the stored file's card.
  const [fileError, setFileError] = useState<string | null>(null);
  // The stored file is being deleted and the flow saved without it.
  const [removing, setRemoving] = useState(false);
  // The upload in progress, and whether the user cancelled it (the uploading card's "×").
  const uploadAbort = useRef<AbortController | null>(null);
  const userCancelled = useRef(false);

  useEffect(() => {
    const sd = state.wizard.sourceData;
    if (sd?.type === "csv") {
      // Functional update + `prev ??` so a rehydrate never clobbers an in-flight
      // uploading/failed card or a just-uploaded one.
      setCsvUpload(
        (prev) => prev ?? { name: sd.name ?? "", size: sd.size ?? 0, status: "success", stored: !!sd.stored }
      );
    }
  }, [state.wizard.sourceData]);

  const clearSource = () => {
    onResetDownstream();
    dispatch({ type: ACTION_TYPES.SET_SOURCE_DATA, payload: null });
  };

  // Reads the CSV in the browser and stores the original on the node at the same time. Only
  // when both succeed does it become the source; then the dataflow is saved (#3624).
  const handleFileSelected = async (file: File) => {
    setFileError(null);
    // An empty file is turned away before anything is stored, as for #3508 resource uploads.
    if (file.size === 0) {
      setCsvUpload({ name: file.name, size: 0, status: "failed", error: getText(i18nKeys.CSV_CARD__EMPTY) });
      return;
    }
    setCsvUpload({ name: file.name, size: file.size, status: "uploading", progress: 0 });
    const abort = new AbortController();
    uploadAbort.current = abort;
    userCancelled.current = false;
    let stored = false;
    let failedStep: FailedStep = "read";
    let sentPercent = 0;

    try {
      const read = readCsvFile(file).catch((error) => {
        failedStep = error instanceof EmptyCsvFileError ? "empty" : "read";
        // Don't store a file that can't be used. Below 100% the server doesn't have the whole
        // file, so cancelling stores nothing. At 100% it stores the file whatever the browser
        // does: let the upload finish so the stored file is removed below.
        if (sentPercent < 100) abort.abort();
        throw error;
      });
      const upload = nodeId
        ? api.nodeFile
            .upload(nodeId, file, {
              signal: abort.signal,
              onProgress: (progress) => {
                sentPercent = progress;
                setCsvUpload((prev) => (prev?.status === "uploading" ? { ...prev, progress } : prev));
              },
            })
            .then(() => {
              stored = true;
            })
            .catch((error) => {
              // A read failure (unreadable or empty) cancels the upload; keep its reason.
              if (failedStep !== "read" && failedStep !== "empty") failedStep = "upload";
              throw error;
            })
        : Promise.resolve();
      failedStep = "upload";
      // Both settle before going on, so a file that was stored is known about and can be removed.
      const [readResult, uploadResult] = await Promise.allSettled([read, upload]);
      if (readResult.status === "rejected") throw readResult.reason;
      if (uploadResult.status === "rejected") throw uploadResult.reason;
      const parsed = readResult.value;
      uploadAbort.current = null;

      onResetDownstream();
      const source = buildCsvSourceData(file.name, parsed.meta.fields ?? [], parsed.data, file.size, stored);
      applySource(source);
      if (onRequestAutoSave) {
        // "Processing" until the dataflow is saved with the new source. If it can't be saved
        // (e.g. the file is so large the save is rejected), the flow could never hold this
        // source, so it is undone like a failed upload.
        setCsvUpload({ name: file.name, size: file.size, status: "uploading", progress: 100 });
        const saveResult = await onRequestAutoSave(source);
        if (saveResult !== "saved") {
          if (saveResult === "too-large") failedStep = "too-large";
          throw new Error(`The dataflow couldn't be saved with this file (${saveResult})`);
        }
      }
      setCsvUpload({ name: file.name, size: file.size, status: "success", stored });
    } catch (error) {
      uploadAbort.current = null;
      if (userCancelled.current) {
        // Cancelled while sending: nothing was stored. Back to the drop zone.
        setCsvUpload(null);
        return;
      }
      console.error("Concept mapping source file failed:", error);
      // A file that was stored but couldn't be used must not be left behind. Awaited, so the
      // failed card (and with it a retry of the same file name) only appears once it's gone.
      if (stored && nodeId) await api.nodeFile.delete(nodeId, file.name).catch(() => undefined);
      // A failed upload must never leave a stale source behind - canProceedStep1 has to see
      // sourceData go back to null.
      clearSource();
      // Widened on purpose: the read and upload callbacks also set it, which TypeScript can't see.
      const step = failedStep as FailedStep;
      setCsvUpload({
        name: file.name,
        size: file.size,
        status: "failed",
        error: getText(
          step === "read"
            ? i18nKeys.CSV_CARD__UNREADABLE
            : step === "empty"
            ? i18nKeys.CSV_CARD__EMPTY
            : step === "too-large"
            ? i18nKeys.CSV_CARD__TOO_LARGE
            : i18nKeys.CSV_CARD__UPLOAD_ERROR
        ),
        // The too-large card follows the design: "File too large · Failed".
        errorStatus: step === "too-large" ? getText(i18nKeys.CSV_CARD__FAILED) : undefined,
      });
    }
  };

  const handleFileRejected = (files: File[]) => {
    setFileError(null);
    setCsvUpload({
      name: files[0]?.name ?? "",
      size: files[0]?.size ?? 0,
      status: "failed",
      error: getText(i18nKeys.CSV_CARD__TYPE_NOT_SUPPORTED),
    });
  };

  const handleCancelUpload = () => {
    userCancelled.current = true;
    uploadAbort.current?.abort();
  };

  // Delete: removes the stored file, clears the source and brings the drop zone back. For a
  // failed card it just dismisses the card.
  const handleDeleteCsvUpload = async () => {
    setFileError(null);
    const wasStoredSource = csvUpload?.status === "success";
    // The card stays, without its download and delete, until the file is gone and the flow
    // is saved without it: a replacement uploaded sooner could be undone by this save.
    setRemoving(true);
    try {
      if (wasStoredSource && csvUpload?.stored && nodeId) {
        try {
          await api.nodeFile.delete(nodeId, csvUpload.name);
        } catch (error) {
          console.error("Concept mapping source file remove failed:", error);
          setFileError(getText(i18nKeys.CSV_CARD__REMOVE_ERROR));
          return;
        }
      }
      clearSource();
      // The file is gone either way; if the save fails the flow stays a draft to save later.
      if (wasStoredSource && onRequestAutoSave && (await onRequestAutoSave(null)) !== "saved") {
        setFileError(getText(i18nKeys.CSV_CARD__SAVE_ERROR));
      }
      setCsvUpload(null);
    } finally {
      setRemoving(false);
    }
  };

  const handleDownload = async () => {
    if (!nodeId || !csvUpload) return;
    setFileError(null);
    try {
      const file = await api.nodeFile.download(nodeId, csvUpload.name);
      if (!file?.data) throw new Error("The download returned no file content");
      saveBase64File(csvUpload.name, file.data, file.contentType);
    } catch (error) {
      console.error("Concept mapping source file download failed:", error);
      setFileError(getText(i18nKeys.CSV_CARD__DOWNLOAD_ERROR));
    }
  };

  const handleDataset = (e: SelectChangeEvent) => {
    dispatch({ type: ACTION_TYPES.SET_DATASET_ID, payload: e.target.value });
  };

  return (
    <div className="concept-mapping__step1">
      <div className="concept-mapping__step1-columns">
        <div className="concept-mapping__step1-panel">
          <Typography variant="subtitle1" className="concept-mapping__step1-panel-title">
            {getText(i18nKeys.STEP1__DATA_SOURCE_TITLE)}
          </Typography>
          <div className="concept-mapping__step1-panel-body">
            {sourceNode ? (
              <>
                <Box className="concept-mapping__step1-card concept-mapping__step1-card--connected">
                  <div className="concept-mapping__step1-card-header">
                    <AccountTreeOutlinedIcon className="concept-mapping__step1-card-icon" />
                    {/* Removes the incoming canvas edge (wired up by the host flow app). */}
                    <Tooltip title={getText(i18nKeys.STEP1__REMOVE_CONNECTION_LABEL)}>
                      <IconButton
                        size="small"
                        aria-label={getText(i18nKeys.STEP1__REMOVE_CONNECTION_LABEL)}
                        className="concept-mapping__step1-card-unlink"
                        onClick={() => onDisconnectSource?.()}
                      >
                        <LinkOffOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </div>
                  <Typography className="concept-mapping__step1-card-title">{sourceNode.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {getText(i18nKeys.STEP1__NODE_TYPE_LABEL)} {friendlyNodeType(sourceNode.type)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {getText(i18nKeys.STEP1__NODE_DESCRIPTION_LABEL)} {sourceNode.description}
                  </Typography>
                </Box>

                {(!nodeColumns || nodeColumns.length === 0) && (
                  <TextField
                    // `variant="standard"` avoids MUI's outlined-variant behavior of rendering the
                    // label a second time inside a <legend> (for the notched-border effect), which
                    // would otherwise make this label text match twice.
                    variant="standard"
                    fullWidth
                    size="small"
                    sx={{ mt: 1 }}
                    label={getText(i18nKeys.STEP1__MANUAL_COLUMNS_LABEL)}
                    value={manualColumns}
                    onChange={(e) => setManualColumns(e.target.value)}
                  />
                )}

                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {getText(i18nKeys.STEP1__CONNECTED_NODE_HINT)}
                </Typography>
              </>
            ) : (
              <>
                {csvUpload ? (
                  // A chosen file - uploading, stored or failed - is a card that takes the
                  // place of both ways to add a source (#3624): delete it to choose again.
                  <>
                    {csvUpload.status === "uploading" ? (
                      <FileUploadItem
                        variant="card"
                        name={csvUpload.name}
                        size={formatFileSize(csvUpload.size)}
                        status="uploading"
                        // At 100% the server has the whole file and is storing it. That can't
                        // be cancelled, so the card says "Processing" and the "×" is greyed out.
                        statusText={
                          (csvUpload.progress ?? 0) < 100
                            ? getText(i18nKeys.CSV_CARD__UPLOADING_PERCENT, [String(csvUpload.progress ?? 0)])
                            : getText(i18nKeys.CSV_CARD__PROCESSING)
                        }
                        onRemove={handleCancelUpload}
                        removeDisabled={(csvUpload.progress ?? 0) >= 100}
                      />
                    ) : csvUpload.status === "success" ? (
                      <FileUploadItem
                        variant="card"
                        name={csvUpload.name}
                        size={formatFileSize(csvUpload.size)}
                        status="complete"
                        statusText={getText(i18nKeys.CSV_CARD__COMPLETE)}
                        // Older nodes were only read in the browser: there's no file to download.
                        onDownload={csvUpload.stored && nodeId && !removing ? handleDownload : undefined}
                        onDelete={removing ? undefined : handleDeleteCsvUpload}
                      />
                    ) : (
                      <FileUploadItem
                        variant="card"
                        name={getText(i18nKeys.CSV_CARD__ERROR_TITLE)}
                        status="error"
                        errorText={csvUpload.error}
                        statusText={csvUpload.errorStatus}
                        onDelete={handleDeleteCsvUpload}
                      />
                    )}
                    {fileError && <FormHelperText error>{fileError}</FormHelperText>}
                    {csvUpload.status !== "failed" && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        {getText(i18nKeys.CSV_CARD__HELPER)}
                      </Typography>
                    )}
                  </>
                ) : (
                  <>
                    <Typography sx={{ mb: 2 }}>{getText(i18nKeys.STEP1__IMPORT_TWO_WAYS)}</Typography>

                    {/* Connecting an upstream SQL/Python node is disabled for now: the node's
                        input handle is removed (see ConceptMappingNode), so this option is greyed
                        out and non-interactive. CSV upload is the only supported source. */}
                    <Box
                      className="concept-mapping__step1-card"
                      sx={{ opacity: 0.5, pointerEvents: "none", cursor: "not-allowed" }}
                      aria-disabled
                    >
                      <AccountTreeOutlinedIcon className="concept-mapping__step1-card-icon" />
                      <Typography className="concept-mapping__step1-card-title">
                        {getText(i18nKeys.STEP1__CONNECT_NODE_OPTION)}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {getText(i18nKeys.STEP1__CONNECT_NODE_DESC)}
                      </Typography>
                    </Box>

                    <div className="concept-mapping__step1-divider">
                      <span>{getText(i18nKeys.STEP1__OR)}</span>
                    </div>

                    <FileUpload
                      density="compact"
                      accept=".csv"
                      hint={getText(i18nKeys.CSV_READER__SUPPORTED_FILE_TYPES)}
                      onFilesSelected={(files) => handleFileSelected(files[0])}
                      onFilesRejected={handleFileRejected}
                    />
                    {fileError && <FormHelperText error>{fileError}</FormHelperText>}
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <div className="concept-mapping__step1-panel">
          <Typography variant="subtitle1" className="concept-mapping__step1-panel-title">
            {getText(i18nKeys.STEP1__SELECT_DATASET_TITLE)}
          </Typography>
          <div className="concept-mapping__step1-panel-body">
            <FormControl fullWidth sx={{ mb: 2 }}>
              <Typography sx={{ mb: 0.5 }}>{getText(i18nKeys.STEP1__DATASET_LABEL)}</Typography>
              <Select
                value={state.wizard.datasetId ?? ""}
                onChange={handleDataset}
                disabled={state.wizard.mappingStarted}
              >
                {sortedDatasets.map((d) => (
                  <MenuItem value={d.id} key={d.id}>
                    {d.studyDetail?.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <Box className="concept-mapping__step1-info-callout">
              <InfoOutlinedIcon fontSize="small" />
              <Typography variant="body2">{getText(i18nKeys.STEP1__DATASET_LOCK_INFO)}</Typography>
            </Box>

            <Checkbox
              checked={state.wizard.loadRecommendationByDefault}
              label={getText(i18nKeys.STEP1__LOAD_RECOMMENDATION)}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                dispatch({ type: ACTION_TYPES.SET_LOAD_RECOMMENDATION, payload: e.target.checked })
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
};
