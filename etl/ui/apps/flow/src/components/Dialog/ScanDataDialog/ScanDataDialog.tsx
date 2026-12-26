import {
  Button,
  Dialog,
  DialogTitle,
  FormControlLabel,
  FormGroup,
  InputLabel,
  TextField,
} from "@mui/material";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import RefreshIcon from "@mui/icons-material/Refresh";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import FormControl from "@mui/material/FormControl";
import MenuItem from "@mui/material/MenuItem";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import React, { FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertToast } from "ui-react";
import { ScanDataDBConnectionForm } from "~/features/flow/types";
import { ConnectionErrorDialog } from "../ErrorConnectionDialog";
import {
  useTestDBConnectionMutation,
  useListNodeFilesQuery,
  useDeleteNodeFileMutation,
  useCreateScanReportMutation,
  useCreateDBScanReportMutation,
  useGetDatabasesQuery,
} from "~/features/flow/slices";
import { ScanDataCsvFiles } from "./ScanDataCsvFiles";
import "./ScanDataDialog.scss";

export type CloseDialogType = "success" | "cancelled";

export interface ScanMetadata {
  dataType: string;
  databaseCode?: string;
  schemaName?: string;
  fileName?: string;
  delimiter?: string;
}

interface ScanDataDialogProps {
  open: boolean;
  onClose?: (type: CloseDialogType) => void;
  nodeId: string;
  setScanId: (id: string) => void;
  setScanMetadata: (metadata: ScanMetadata) => void;
  // The last scan failed and the user came back here: show the "Scan failed" toast once.
  lastScanFailed?: boolean;
  onLastScanFailedSeen?: () => void;
}

const EMPTY_DBCONNECTION_FORM_DATA = {
  databaseCode: "",
  schema: "",
};

const DELIMITERS = [
  {
    name: ",",
    value: ",",
  },
  {
    name: ";",
    value: ";",
  },
  {
    name: "|",
    value: "|",
  },
  {
    name: "Tab",
    value: "tab",
  },
  {
    name: "Space",
    value: " ",
  },
];

export const ScanDataDialog: FC<ScanDataDialogProps> = ({
  open,
  onClose,
  nodeId,
  setScanId,
  setScanMetadata,
  lastScanFailed,
  onLastScanFailedSeen,
}) => {
  const [availableTables, setAvailableTables] = useState<string[]>([]);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  // "Clear all" couldn't remove every stored CSV (#3624).
  const [clearFailed, setClearFailed] = useState(false);
  const [dataType, setInternalDataType] = useState("");
  const [loading, setLoading] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [delimiter, setDelimiter] = useState(DELIMITERS[0].value);
  const [dbConnectionForm, setDbConnectionForm] =
    useState<ScanDataDBConnectionForm>(EMPTY_DBCONNECTION_FORM_DATA);
  const [canConnect, setCanConnect] = useState(false);
  const [connectionErrorDialogVisible, setConnectionErrorDialogVisible] =
    useState(false);
  const [connectionErrorMessage, setConnectionErrorMesssage] =
    useState<string>("");
  const [scanFailedToast, setScanFailedToast] = useState(false);
  const intervalRef = useRef<number | null>(null);

  const [testDBConnection] = useTestDBConnectionMutation();
  const [deleteNodeFile] = useDeleteNodeFileMutation();
  const [createDBScanReport] = useCreateDBScanReportMutation();
  const [createScanReport] = useCreateScanReportMutation();

  const { data: databases = [], isLoading: isLoadingDatabases } =
    useGetDatabasesQuery();

  // The CSVs stored on the node (#3624). Files are stored when picked, and the scan reads
  // every CSV on the node, so this list is what gets scanned.
  const {
    data: nodeFiles = [],
    isError: listFailed,
    refetch: refetchNodeFiles,
  } = useListNodeFilesQuery(nodeId, {
    skip: !open || dataType !== "csv",
    refetchOnMountOrArgChange: true,
  });
  const storedCsvFiles = useMemo(
    () => nodeFiles.filter((file) => file.type === "CSV"),
    [nodeFiles],
  );
  const storedCsvNames = useMemo(
    () => storedCsvFiles.map((file) => file.name),
    [storedCsvFiles],
  );

  // A table whose CSV was deleted can't be scanned: drop it from the list and the selection (#3624).
  useEffect(() => {
    if (dataType !== "csv") return;
    const keepStored = (names: string[]) => {
      const remaining = names.filter((name) => storedCsvNames.includes(name));
      return remaining.length === names.length ? names : remaining;
    };
    setAvailableTables(keepStored);
    setSelectedTables(keepStored);
  }, [dataType, storedCsvNames]);

  useEffect(() => {
    if (open && lastScanFailed) {
      setScanFailedToast(true);
      typeof onLastScanFailedSeen === "function" && onLastScanFailedSeen();
    }
  }, [open, lastScanFailed, onLastScanFailedSeen]);

  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const handleClose = useCallback(
    (type: CloseDialogType) => {
      typeof onClose === "function" && onClose(type);
    },
    [onClose],
  );

  const handleApply = useCallback(async () => {
    try {
      setLoading(true);
      if (dataType === "csv") {
        await scanData();
        setScanMetadata({
          dataType: "csv",
          fileName: storedCsvNames.join(", "),
          delimiter,
        });
      } else {
        await scanDBData();
        setScanMetadata({
          dataType: "postgresql",
          databaseCode: dbConnectionForm.databaseCode,
          schemaName: dbConnectionForm.schema,
        });
      }
      handleClose("success");
    } catch (err: any) {
      console.error("err", err);
      // The scan couldn't be started: stay here and say so, instead of opening the
      // progress dialog for a scan that doesn't exist.
      setScanFailedToast(true);
    } finally {
      setLoading(false);
    }
  }, [
    selectedTables,
    dataType,
    storedCsvNames,
    nodeId,
    delimiter,
    dbConnectionForm,
    setScanMetadata,
  ]);

  const handleDataTypeChange = useCallback(
    (event: SelectChangeEvent<string>) => {
      resetForm();
      setInternalDataType(event.target.value);
    },
    [dataType],
  );

  const handleDelimiterChange = useCallback(
    (event: SelectChangeEvent<string>) => {
      setDelimiter(event.target.value as string);
    },
    [],
  );

  const handleTestConnection = useCallback(async () => {
    try {
      setTestingConnection(true);

      if (dataType === "csv") {
        setAvailableTables(storedCsvNames);
      } else {
        try {
          const res = await testDBConnection({
            connectionDetail: dbConnectionForm,
          }).unwrap();
          if (res.canConnect) {
            setCanConnect(true);
            setAvailableTables(res.tableNames);
          } else {
            setCanConnect(false);
            setConnectionErrorMesssage(res.message);
            setConnectionErrorDialogVisible(true);
            setAvailableTables([]);
          }
        } catch (error: any) {
          console.log("error", error);
          setCanConnect(false);
          setConnectionErrorMesssage(`[${error.status}] ${error.data}`);
          setConnectionErrorDialogVisible(true);
          setAvailableTables([]);
        }
      }
    } finally {
      setTestingConnection(false);
    }
  }, [dbConnectionForm, storedCsvNames, dataType]);

  // Resets the form as "Clear all" always did. Changing the data type uses this too, so it
  // doesn't delete anything.
  const resetForm = useCallback(() => {
    setClearFailed(false);
    if (dataType === "csv") {
      setInternalDataType("");
      setSelectedTables([]);
      setAvailableTables([]);
      setDelimiter(DELIMITERS[0].value);
    } else {
      setDbConnectionForm(EMPTY_DBCONNECTION_FORM_DATA);
    }
  }, [dataType]);

  // "Clear all": for CSV files it also deletes every CSV stored on the node, since those
  // are what a scan reads (#3624). No confirmation, like the form reset before.
  const handleClear = useCallback(async () => {
    setClearFailed(false);
    if (dataType === "csv") {
      // One file that can't be removed doesn't stop the others.
      const removed = await Promise.all(
        storedCsvNames.map((fileName) =>
          deleteNodeFile({ nodeId, fileName })
            .unwrap()
            .then(() => true)
            .catch((error) => {
              console.error(`Clear all: ${fileName} couldn't be removed`, error);
              return false;
            }),
        ),
      );
      refetchNodeFiles();
      // A file left behind would still be scanned: keep the list showing it, with the reason.
      if (removed.includes(false)) {
        setClearFailed(true);
        return;
      }
    }
    resetForm();
  }, [dataType, storedCsvNames, deleteNodeFile, nodeId, refetchNodeFiles, resetForm]);

  const handleSelectedFile = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>, file: string) => {
      if (event.target.checked) {
        setSelectedTables((prev) => [...prev, file]);
      } else {
        setSelectedTables((prev) => prev.filter((f) => f !== file));
      }
    },
    [],
  );

  const handleSelectedFileAll = useCallback(
    (select: boolean) => {
      if (select) {
        setSelectedTables(availableTables);
      } else {
        setSelectedTables([]);
      }
    },
    [availableTables],
  );

  const checkSelectedFile = useCallback(
    (file: string): boolean | undefined =>
      selectedTables.some((selectedFile) => selectedFile === file),
    [selectedTables],
  );

  const scanData = useCallback(async () => {
    try {
      setLoading(true);
      if (selectedTables.length > 0) {
        const response = await createScanReport({
          nodeId,
          fileNames: selectedTables,
          delimiter,
        }).unwrap();
        const flowRunId = response.flowRunId;
        setScanId(flowRunId);
      } else {
        console.error("No tables selected");
      }
    } catch (error) {
      console.error("Failed to create scan report from CSV", error);
      setLoading(false);
      throw error;
    }
  }, [selectedTables, delimiter, nodeId]);

  const scanDBData = useCallback(async () => {
    try {
      setLoading(true);
      if (canConnect) {
        const response = await createDBScanReport({
          nodeId,
          postgresqlForm: dbConnectionForm,
          tablesToScan: selectedTables,
        }).unwrap();
        const flowRunId = response.flowRunId;
        setScanId(flowRunId);
      } else {
        console.error("No connection to the database was established");
      }
    } catch (error) {
      console.error("Failed to create scan report from DB", error);
      setLoading(false);
      throw error;
    }
  }, [dbConnectionForm, selectedTables, canConnect]);

  const isFormValid = (formData: ScanDataDBConnectionForm) => {
    return formData.databaseCode !== "" && formData.schema !== "";
  };

  const canFindTables =
    !testingConnection &&
    (dataType === "csv"
      ? storedCsvNames.length > 0
      : isFormValid(dbConnectionForm));

  return (
    <Dialog
      className="scan-data-dialog"
      title="Scan Data"
      open={open}
      maxWidth="md"
      fullWidth
    >
      <DialogTitle>Scan Data</DialogTitle>
      <Divider />
      <div className="scan-data-dialog__content">
        <div className="scan-data-dialog__container">
          <div className="container-header">1. Select data location</div>
          <div className="container-content-data">
            <div className="form-container">
              <FormControl
                fullWidth
                variant="standard"
                className="scan-data-dialog__form-control"
              >
                <InputLabel>Data type</InputLabel>
                <Select
                  value={dataType}
                  label="Data type"
                  onChange={handleDataTypeChange}
                >
                  <MenuItem value="csv">CSV file</MenuItem>
                  <MenuItem value="postgresql">PostgreSQL</MenuItem>
                </Select>
              </FormControl>
              {dataType === "csv" && (
                <>
                  <div className="scan-data-dialog__form-control">
                    <div className="scan-data-dialog__upload-label">
                      Upload file (Select 1 or more files)
                    </div>
                    <ScanDataCsvFiles
                      nodeId={nodeId}
                      storedFiles={storedCsvFiles}
                      listFailed={listFailed}
                      onStoredFilesChanged={refetchNodeFiles}
                      clearFailed={clearFailed}
                    />
                  </div>

                  <FormControl
                    fullWidth
                    variant="standard"
                    className="scan-data-dialog__form-control"
                  >
                    <InputLabel>Delimiter</InputLabel>
                    <Select
                      value={delimiter}
                      label="Delimiter"
                      onChange={handleDelimiterChange}
                    >
                      {DELIMITERS.map((delimiter) => (
                        <MenuItem key={delimiter.value} value={delimiter.value}>
                          {delimiter.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Button onClick={handleClear}>Clear all</Button>
                </>
              )}
              {dataType !== "csv" && dataType !== "" && (
                <>
                  <FormControl
                    fullWidth
                    variant="standard"
                    className="scan-data-dialog__form-control"
                  >
                    <InputLabel>Database</InputLabel>
                    <Select
                      value={dbConnectionForm.databaseCode}
                      onChange={(e: SelectChangeEvent<string>) =>
                        setDbConnectionForm((prev) => ({
                          ...prev,
                          databaseCode: e.target.value,
                        }))
                      }
                      disabled={isLoadingDatabases}
                    >
                      {databases.map((db) => (
                        <MenuItem key={db.code} value={db.code}>
                          {db.code} - {db.dialect}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControl
                    fullWidth
                    variant="standard"
                    className="scan-data-dialog__form-control"
                  >
                    <TextField
                      name="schema"
                      label="Schema Name"
                      value={dbConnectionForm.schema}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        setDbConnectionForm((prev) => ({
                          ...prev,
                          schema: e.target.value,
                        }))
                      }
                      variant="standard"
                    />
                  </FormControl>
                  <Button onClick={handleClear}>Clear all</Button>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="scan-data-dialog__container">
          <div className="container-header">2. Select table to scan</div>
          <div className="container-content-scan">
            {availableTables.length ? (
              <>
                <div className="scan-data-dialog__table-actions">
                  <div>
                    <Button onClick={() => handleSelectedFileAll(true)}>
                      Select all
                    </Button>
                    <Button onClick={() => handleSelectedFileAll(false)}>
                      Deselect all
                    </Button>
                  </div>
                  <IconButton
                    aria-label="Find tables again"
                    title="Find tables again"
                    onClick={handleTestConnection}
                    disabled={!canFindTables}
                  >
                    <RefreshIcon />
                  </IconButton>
                </div>
                <FormGroup>
                  {availableTables.map((file) => (
                    <FormControlLabel
                      key={file}
                      control={
                        <Checkbox
                          checked={checkSelectedFile(file)}
                          onChange={(event) => handleSelectedFile(event, file)}
                        />
                      }
                      label={file}
                    />
                  ))}
                </FormGroup>
              </>
            ) : (
              <div className="scan-data-dialog__empty">
                <DescriptionOutlinedIcon className="scan-data-dialog__empty-icon" />
                <div className="scan-data-dialog__empty-text">
                  Select a data location first then click the{" "}
                  <strong>Find tables</strong> button below to see available
                  tables to scan.
                </div>
                <Button
                  onClick={handleTestConnection}
                  variant="outlined"
                  disabled={!canFindTables}
                >
                  {testingConnection ? "Finding tables..." : "Find tables"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
      <Divider />
      <div className="button-group-actions">
        <Button
          onClick={() => handleClose("cancelled")}
          variant="outlined"
          disabled={loading}
        >
          Cancel
        </Button>
        <Button
          onClick={handleApply}
          variant="contained"
          disabled={selectedTables.length === 0}
        >
          {loading ? "Loading..." : "Scan data"}
        </Button>
      </div>
      <AlertToast
        open={scanFailedToast}
        onClose={() => setScanFailedToast(false)}
        severity="error"
        title="Scan failed"
      >
        Check your source and rescan.
      </AlertToast>
      {connectionErrorDialogVisible && (
        <ConnectionErrorDialog
          open={connectionErrorDialogVisible}
          onClose={() => setConnectionErrorDialogVisible(false)}
          errorMessage={connectionErrorMessage}
        />
      )}
    </Dialog>
  );
};
