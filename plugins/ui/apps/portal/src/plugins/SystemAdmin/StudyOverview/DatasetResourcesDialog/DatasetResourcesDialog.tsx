import InputAdornment from "@mui/material/InputAdornment";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import FileDownloadOutlinedIcon from "@mui/icons-material/FileDownloadOutlined";
import SearchIcon from "@mui/icons-material/Search";
import {
  Button,
  Dialog,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
} from "ui-react";
import React, { ChangeEvent, FC, useCallback, useMemo, useState } from "react";
import { api } from "../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../contexts";
import { useDatasetResources, useDialogHelper, useResourceUploadConfig } from "../../../../hooks";
import { CloseDialogType, DatasetResource, Feedback, Study } from "../../../../types";
import { downloadFromJsonResponse } from "../../../../utils/downloadResource";
import {
  formatFileTypeList,
  formatMaxFileSize,
  parseResourceSize,
  toAcceptAttribute,
} from "../../../../utils/resourceUpload";
import DatasetDeleteResourceDialog from "./DatasetDeleteResourceDialog/DatasetDeleteResourceDialog";
import "./DatasetResourcesDialog.scss";
import DatasetResourceUploadConfirmDialog from "./DatasetResourceUploadConfirmDialog/DatasetResourceUploadConfirmDialog";

// Light tooltip from the design. pre-line keeps the line break from the
// translation text.
const addFileTooltipSx = {
  backgroundColor: "#fff",
  color: "#5f6368",
  fontSize: 12,
  lineHeight: 1.5,
  maxWidth: 240,
  padding: "8px 12px",
  boxShadow: "0 2px 8px rgba(0, 0, 0, 0.15)",
  whiteSpace: "pre-line",
} as const;

type SortKey = "name" | "size";
type Sort = { key: SortKey; dir: "asc" | "desc" };

interface DatasetResourcesDialogProps {
  study?: Study;
  open: boolean;
  onClose?: () => void;
}

const DatasetResourcesDialog: FC<DatasetResourcesDialogProps> = ({ study, open, onClose }) => {
  const { getText, i18nKeys } = useTranslation();
  const datasetId = study?.id || "";
  const [feedback, setFeedback] = useState<Feedback>({});
  const hiddenFileInput = React.useRef<HTMLInputElement>(null);
  const [refetch, setRefetch] = useState(0);
  const [resources, loading, error] = useDatasetResources(datasetId, refetch);
  const [showConfirmDialog, openConfirmDialog, closeConfirmDialog] = useDialogHelper(false);
  const [showDeleteDialog, openDeleteDialog, closeDeleteDialog] = useDialogHelper(false);
  const [selectedFile, setSelectedFile] = useState<File>();
  const [activeResource, setActiveResource] = useState<DatasetResource>();
  const [downloading, setDownloading] = useState<string>();
  const [uploadConfig] = useResourceUploadConfig();
  const { setSuccessFeedback } = useFeedback();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>();

  // Search matches anywhere in the file name, ignoring case. Sorting is by one
  // column at a time; clicking it again flips the direction.
  const visibleResources = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = term ? resources.filter((r) => r.name.toLowerCase().includes(term)) : resources;
    if (!sort) return list;
    const compare = (a: DatasetResource, b: DatasetResource) =>
      sort.key === "size"
        ? parseResourceSize(a.size) - parseResourceSize(b.size)
        : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    const sorted = [...list].sort(compare);
    return sort.dir === "asc" ? sorted : sorted.reverse();
  }, [resources, search, sort]);

  const handleSort = useCallback((key: SortKey) => {
    setSort((current) => ({ key, dir: current?.key === key && current.dir === "asc" ? "desc" : "asc" }));
  }, []);

  const sortDirection = (key: SortKey) => (sort?.key === key ? sort.dir : false);

  const handleClose = useCallback(() => {
    setFeedback({});
    typeof onClose === "function" && onClose();
  }, [onClose, setFeedback]);

  const handleAddFile = useCallback(() => {
    setFeedback({});

    if (hiddenFileInput.current !== null) {
      hiddenFileInput.current.click();
    }
  }, [hiddenFileInput]);

  const handleConfirmUpload = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      if (!e.target.files || e.target.files.length == 0) return;

      setSelectedFile(e.target.files[0]);
      openConfirmDialog();
    },
    [openConfirmDialog]
  );

  const handleConfirmUploadClose = useCallback(
    async (type: CloseDialogType, resource?: DatasetResource) => {
      if (!datasetId) return;

      if (type === "success") {
        setRefetch((refetch) => refetch + 1);
        if (resource) {
          setSuccessFeedback(getText(i18nKeys.DATASET_RESOURCES_DIALOG__UPLOAD_SUCCESS, [resource.name]));
        }
      }

      closeConfirmDialog();
    },
    [closeConfirmDialog, datasetId, setSuccessFeedback, getText, i18nKeys]
  );

  const handleDownloadResource = useCallback(
    async (resource: DatasetResource) => {
      try {
        setDownloading(resource.name);
        const response = await api.systemPortal.downloadResource(datasetId, resource.name);
        await downloadFromJsonResponse(response, resource.name);
      } catch (error) {
        console.error("File Download error:", error);
        setFeedback({
          type: "error",
          message: getText(i18nKeys.DATASET_RESOURCES_DIALOG__ERROR),
        });
      } finally {
        setDownloading(undefined);
      }
    },
    [datasetId, getText, i18nKeys]
  );

  const handleDeleteResource = useCallback(
    (resource: DatasetResource) => {
      setActiveResource(resource);
      openDeleteDialog();
    },
    [openDeleteDialog]
  );

  const handleDeleteResourceClose = useCallback(
    async (type: CloseDialogType) => {
      if (!datasetId) return;

      if (type === "success") {
        setSuccessFeedback(getText(i18nKeys.DATASET_RESOURCES_DIALOG__SUCCESS));
        setRefetch((refetch) => refetch + 1);
      }

      closeDeleteDialog();
    },
    [closeDeleteDialog, datasetId, setSuccessFeedback, getText, i18nKeys]
  );

  if (error) console.error(error.message);

  return (
    <>
      <Dialog
        className="dataset-resources-dialog"
        size="l"
        title={`${getText(i18nKeys.DATASET_RESOURCES_DIALOG__TITLE_1)} - ${
          study?.studyDetail?.name || getText(i18nKeys.DATASET_RESOURCES_DIALOG__TITLE_2)
        }`}
        open={open}
        onClose={handleClose}
        banner={feedback.message ? { severity: "error", message: feedback.message } : undefined}
      >
        <div className="dataset-resources-dialog__content">
          <div className="dataset-resources-dialog__content-header">
            <TextField
              className="dataset-resources-dialog__search"
              hideDetails
              placeholder={getText(i18nKeys.DATASET_RESOURCES_DIALOG__SEARCH)}
              value={search}
              onChange={setSearch}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
            <Tooltip
              title={
                uploadConfig
                  ? getText(i18nKeys.DATASET_RESOURCES_DIALOG__ADD_FILE_TOOLTIP, [
                      formatFileTypeList(uploadConfig.allowedExtensions),
                      formatMaxFileSize(uploadConfig.maxFileSizeBytes),
                    ])
                  : ""
              }
              placement="bottom-end"
              arrow
              slotProps={{ tooltip: { sx: addFileTooltipSx }, arrow: { sx: { color: "#fff" } } }}
            >
              <span>
                <Button variant="primary" prependIcon={<AddIcon />} onClick={handleAddFile}>
                  {getText(i18nKeys.DATASET_RESOURCES_DIALOG__ADD_FILE)}
                </Button>
              </span>
            </Tooltip>
            <input
              type="file"
              name="resourceFile"
              accept={uploadConfig ? toAcceptAttribute(uploadConfig.allowedExtensions) : undefined}
              ref={hiddenFileInput}
              onChange={handleConfirmUpload}
              onClick={() => {
                if (hiddenFileInput.current) {
                  hiddenFileInput.current.value = "";
                }
              }}
              style={{ display: "none" }}
            />
          </div>
          {loading ? (
            <Spinner center />
          ) : (
            <Table>
              <colgroup>
                <col />
                <col style={{ width: 140 }} />
                <col style={{ width: 240 }} />
              </colgroup>
              <TableHead>
                <TableRow>
                  <TableCell header sortable sortDirection={sortDirection("name")} onSort={() => handleSort("name")}>
                    {getText(i18nKeys.DATASET_RESOURCES_DIALOG__FILENAME)}
                  </TableCell>
                  <TableCell header sortable sortDirection={sortDirection("size")} onSort={() => handleSort("size")}>
                    {getText(i18nKeys.DATASET_RESOURCES_DIALOG__SIZE)}
                  </TableCell>
                  <TableCell header>{getText(i18nKeys.DATASET_RESOURCES_DIALOG__ACTION)}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(!resources || resources.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={3} align="center">
                      {getText(i18nKeys.DATASET_RESOURCES_DIALOG__NO_FILE_AVAILABLE)}
                    </TableCell>
                  </TableRow>
                )}
                {resources.length > 0 && visibleResources.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} align="center">
                      {getText(i18nKeys.DATASET_RESOURCES_DIALOG__NO_MATCH)}
                    </TableCell>
                  </TableRow>
                )}
                {visibleResources.map((res) => (
                  <TableRow key={res.name}>
                    <TableCell>{res.name}</TableCell>
                    <TableCell>{res.size}</TableCell>
                    <TableCell>
                      <div className="dataset-resources-dialog__actions">
                        <Button
                          variant="ghost"
                          size="sm"
                          prependIcon={<FileDownloadOutlinedIcon />}
                          loading={downloading === res.name}
                          onClick={() => handleDownloadResource(res)}
                        >
                          {getText(i18nKeys.DATASET_RESOURCES_DIALOG__DOWNLOAD)}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          prependIcon={<DeleteOutlineIcon />}
                          onClick={() => handleDeleteResource(res)}
                        >
                          {getText(i18nKeys.DATASET_RESOURCES_DIALOG__DELETE)}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </Dialog>
      {study?.id && (
        <DatasetResourceUploadConfirmDialog
          datasetId={study.id}
          file={selectedFile}
          uploadConfig={uploadConfig}
          open={showConfirmDialog}
          onClose={handleConfirmUploadClose}
        />
      )}
      {study?.id && activeResource && (
        <DatasetDeleteResourceDialog
          datasetId={study.id}
          resource={activeResource}
          open={showDeleteDialog}
          onClose={handleDeleteResourceClose}
        />
      )}
    </>
  );
};

export default DatasetResourcesDialog;
