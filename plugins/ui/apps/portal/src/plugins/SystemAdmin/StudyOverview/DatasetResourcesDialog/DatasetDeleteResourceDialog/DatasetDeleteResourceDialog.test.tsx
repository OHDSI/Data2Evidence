import React, { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DatasetDeleteResourceDialog from "./DatasetDeleteResourceDialog";

const mockDeleteResource = jest.fn();
const mockGetResources = jest.fn();
const mockSetFeedback = jest.fn();

jest.mock("../../../../../contexts", () => ({
  useTranslation: () => ({
    getText: (key: string, params?: string[]) => (params ? `${key}:${params.join("|")}` : key),
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
    locale: "en",
  }),
  useFeedback: () => ({ setFeedback: mockSetFeedback }),
}));

jest.mock("../../../../../axios/api", () => ({
  api: {
    systemPortal: {
      deleteResource: (...args: unknown[]) => mockDeleteResource(...args),
      getResources: (...args: unknown[]) => mockGetResources(...args),
    },
  },
}));

const RESOURCE = { name: "dqd_results.json", size: "18.4 MB", type: "json" } as any;
const YES = "DATASET_DELETE_RESOURCE_DIALOG__YES";
const CANCEL = "DATASET_DELETE_RESOURCE_DIALOG__CANCEL";

// A Delete button that opens the dialog, like the row action in the Resources
// table, so focus return can be checked.
const Harness = ({ onClose }: { onClose: jest.Mock }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Delete</button>
      <DatasetDeleteResourceDialog
        datasetId="ds-1"
        resource={RESOURCE}
        open={open}
        onClose={(type, name) => {
          onClose(type, name);
          setOpen(false);
        }}
      />
    </>
  );
};

const openDialog = () => {
  const onClose = jest.fn();
  render(<Harness onClose={onClose} />);
  const trigger = screen.getByText("Delete");
  trigger.focus();
  fireEvent.click(trigger);
  return { onClose, trigger };
};

beforeEach(() => {
  mockDeleteResource.mockReset();
  mockGetResources.mockReset();
  mockSetFeedback.mockReset();
});

describe("DatasetDeleteResourceDialog", () => {
  it("asks for confirmation with the file name and does not delete on open", () => {
    openDialog();

    expect(screen.getByText("DATASET_DELETE_RESOURCE_DIALOG__TITLE")).toBeTruthy();
    expect(screen.getByText("DATASET_DELETE_RESOURCE_DIALOG__CONFIRM:dqd_results.json")).toBeTruthy();
    expect(screen.getByText(YES)).toBeTruthy();
    expect(screen.getByText(CANCEL)).toBeTruthy();
    expect(mockDeleteResource).not.toHaveBeenCalled();
  });

  it("closes without deleting on Cancel and returns focus to the Delete button", async () => {
    const { onClose, trigger } = openDialog();

    fireEvent.click(screen.getByText(CANCEL));

    expect(onClose).toHaveBeenCalledWith("cancelled", undefined);
    expect(mockDeleteResource).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(YES)).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("closes without deleting on Esc", async () => {
    const { onClose } = openDialog();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(onClose).toHaveBeenCalledWith("cancelled", undefined);
    expect(mockDeleteResource).not.toHaveBeenCalled();
  });

  it("closes without deleting on the close icon", async () => {
    const { onClose } = openDialog();

    fireEvent.click(screen.getByRole("button", { name: /close/i }));

    expect(onClose).toHaveBeenCalledWith("cancelled", undefined);
    expect(mockDeleteResource).not.toHaveBeenCalled();
  });

  it("deletes the file and reports success on Yes, delete", async () => {
    mockDeleteResource.mockResolvedValue({});
    const { onClose } = openDialog();

    fireEvent.click(screen.getByText(YES));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith("success", "dqd_results.json"));
    expect(mockDeleteResource).toHaveBeenCalledWith("ds-1", "dqd_results.json");
    expect(mockSetFeedback).not.toHaveBeenCalled();
    expect(mockGetResources).not.toHaveBeenCalled();
  });

  it("disables Yes, delete while the request is in progress", async () => {
    let finish: () => void = () => undefined;
    mockDeleteResource.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    openDialog();

    fireEvent.click(screen.getByText(YES));

    await waitFor(() => expect(screen.getByText(YES).closest("button")?.disabled).toBe(true));
    fireEvent.click(screen.getByText(YES));
    expect(mockDeleteResource).toHaveBeenCalledTimes(1);
    finish();
  });

  it("keeps the dialog open and shows the fixed error toast when deletion fails", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockDeleteResource.mockRejectedValue({ data: { message: "Error occurred in Supabase storage object deletion" } });
    mockGetResources.mockResolvedValue({ resources: [RESOURCE, { name: "other.csv" }] });
    const { onClose } = openDialog();

    fireEvent.click(screen.getByText(YES));

    await waitFor(() =>
      expect(mockSetFeedback).toHaveBeenCalledWith({
        variant: "alert",
        type: "error",
        title: "DATASET_DELETE_RESOURCE_DIALOG__ERROR_TITLE",
        message: "DATASET_DELETE_RESOURCE_DIALOG__ERROR",
        autoClose: 5000,
      })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(YES)).toBeTruthy();
    consoleError.mockRestore();
  });

  it("reports success when the delete response fails but the file is no longer listed", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockDeleteResource.mockRejectedValue({ status: 502 });
    mockGetResources.mockResolvedValue({ resources: [{ name: "other.csv" }] });
    const { onClose } = openDialog();

    fireEvent.click(screen.getByText(YES));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith("success", "dqd_results.json"));
    expect(mockGetResources).toHaveBeenCalledWith("ds-1");
    expect(mockSetFeedback).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("shows the error toast when the delete fails and the list can't be loaded either", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockDeleteResource.mockRejectedValue({ status: 502 });
    mockGetResources.mockRejectedValue({ status: 502 });
    const { onClose } = openDialog();

    fireEvent.click(screen.getByText(YES));

    await waitFor(() => expect(mockSetFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: "error" })));
    expect(onClose).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
