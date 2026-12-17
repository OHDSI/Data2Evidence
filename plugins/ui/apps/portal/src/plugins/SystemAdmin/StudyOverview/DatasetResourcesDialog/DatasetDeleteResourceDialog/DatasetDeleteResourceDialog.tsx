import React, { FC, useCallback } from "react";
import { CloseDialogType, DatasetResource } from "../../../../../types";
import { api } from "../../../../../axios/api";
import { useFeedback, useTranslation } from "../../../../../contexts";
import { ConfirmActionDialog } from "../../../../../components/ConfirmActionDialog/ConfirmActionDialog";

// True only when the list loads and the file isn't in it. If the list can't be
// loaded either, we can't tell, so the delete is treated as failed.
const isNoLongerListed = async (datasetId: string, fileName: string): Promise<boolean> => {
  try {
    const response = await api.systemPortal.getResources(datasetId);
    const resources: DatasetResource[] | undefined = response?.resources;
    return Array.isArray(resources) && !resources.some((r) => r.name === fileName);
  } catch {
    return false;
  }
};

interface DatasetDeleteResourceDialogProps {
  datasetId: string;
  resource: DatasetResource;
  open: boolean;
  onClose?: (type: CloseDialogType, resourceId?: string) => void;
}

const DatasetDeleteResourceDialog: FC<DatasetDeleteResourceDialogProps> = ({ datasetId, resource, open, onClose }) => {
  const { getText, i18nKeys } = useTranslation();
  const { setFeedback } = useFeedback();

  // Never rethrows: the confirm dialog has no catch, and a failure keeps it
  // open for a retry. The backend's message is technical and English only, so
  // it goes to the console and the user sees the fixed text.
  const handleConfirm = useCallback(async () => {
    try {
      await api.systemPortal.deleteResource(datasetId, resource.name);
    } catch (error) {
      console.error("Error when trying to delete resource", error);
      // The file can be deleted even though the response failed (timeout, dropped
      // connection, 502). If it's no longer listed, the delete worked.
      if (await isNoLongerListed(datasetId, resource.name)) {
        typeof onClose === "function" && onClose("success", resource.name);
        return;
      }
      setFeedback({
        variant: "alert",
        type: "error",
        title: getText(i18nKeys.DATASET_DELETE_RESOURCE_DIALOG__ERROR_TITLE),
        message: getText(i18nKeys.DATASET_DELETE_RESOURCE_DIALOG__ERROR),
        autoClose: 5000,
      });
      return;
    }
    typeof onClose === "function" && onClose("success", resource.name);
  }, [datasetId, resource, onClose, setFeedback, getText, i18nKeys]);

  return (
    <ConfirmActionDialog
      open={open}
      danger
      title={getText(i18nKeys.DATASET_DELETE_RESOURCE_DIALOG__TITLE)}
      confirmLabel={getText(i18nKeys.DATASET_DELETE_RESOURCE_DIALOG__YES)}
      cancelLabel={getText(i18nKeys.DATASET_DELETE_RESOURCE_DIALOG__CANCEL)}
      onConfirm={handleConfirm}
      onClose={() => typeof onClose === "function" && onClose("cancelled")}
    >
      {getText(i18nKeys.DATASET_DELETE_RESOURCE_DIALOG__CONFIRM, [resource.name])}
    </ConfirmActionDialog>
  );
};

export default DatasetDeleteResourceDialog;
