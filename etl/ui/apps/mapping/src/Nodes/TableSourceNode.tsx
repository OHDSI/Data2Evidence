import { useState } from "react";
import { NodeProps } from "reactflow";
import { Button } from "@mui/material";
import { ScanDataDialog } from "../components/ScanDataDialog/ScanDataDialog";
import { ScanProgressDialog } from "../components/ScanProgressDialog/ScanProgressDialog";
import { useDialog, useTable } from "../contexts";
import { MappingHandle } from "./MappingHandle";
import { CloseDialogType } from "../components/ScanDataDialog/ScanDataDialog";
import "./BaseNode.scss";
import "./TableNode.scss";

export const TableSourceNode = (props: NodeProps) => {
  const { openLoadMappingDialog } = useDialog();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [scanId, setScanId] = useState<string>("");
  const { sourceHandles } = useTable();

  const openScanDataDialog = () => {
    setIsDialogOpen(true);
  };

  const [isScanProgressDialogOpen, setScanProgressDialogOpen] = useState(false);

  const handleScanDataDialogClose = (type: CloseDialogType) => {
    setIsDialogOpen(false);
    if (type === "success") {
      setScanProgressDialogOpen(true);
    }
  };

  // Back from the progress dialog. After a failed scan the Scan data dialog shows a
  // "Scan failed" toast (#3624).
  const [lastScanFailed, setLastScanFailed] = useState(false);
  const handleBack = (failed: boolean) => {
    setLastScanFailed(failed);
    setScanProgressDialogOpen(false);
    setIsDialogOpen(true);
  };

  const handleScanProgressDialogClose = () => {
    setScanProgressDialogOpen(false);
  };

  return (
    <div className="base-node table-node nodrag">
      <div className="content-container">
        {sourceHandles.length ? (
          <div className="handle-container scroll-shadow">
            {sourceHandles.map((node) => (
              <MappingHandle {...node} key={node.id} />
            ))}
          </div>
        ) : (
          <div className="action-container">
            <div className="description">Please scan data or open mapping to see Source tables</div>
            <div className="button-group">
              <Button variant="contained" fullWidth onClick={openScanDataDialog}>
                Scan Data
              </Button>
              <Button variant="contained" fullWidth onClick={() => openLoadMappingDialog(true)}>
                Open Mapping
              </Button>
            </div>
          </div>
        )}
      </div>
      <ScanDataDialog
        open={isDialogOpen}
        onClose={handleScanDataDialogClose}
        setScanId={setScanId}
        lastScanFailed={lastScanFailed}
        onLastScanFailedSeen={() => setLastScanFailed(false)}
      />
      <ScanProgressDialog
        open={isScanProgressDialogOpen}
        onBack={handleBack}
        onClose={handleScanProgressDialogClose}
        nodeId={props.id}
        scanId={scanId}
      />
    </div>
  );
};
