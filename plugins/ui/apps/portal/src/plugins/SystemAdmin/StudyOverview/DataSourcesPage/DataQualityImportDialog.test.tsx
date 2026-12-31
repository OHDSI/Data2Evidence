import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DataQualityImportDialog from "./DataQualityImportDialog";

const mockUpload = jest.fn();
const mockCancel = jest.fn();
const mockSetFeedback = jest.fn();

jest.mock("../../../../contexts", () => ({
  useTranslation: () => ({
    getText: (key: string) => key,
    i18nKeys: new Proxy({}, { get: (_target, prop) => prop }),
  }),
  useFeedback: () => ({ setFeedback: mockSetFeedback }),
}));
jest.mock("../../../../hooks", () => ({ useResourceUploadConfig: () => [undefined, false] }));
jest.mock("../../../../axios/api", () => ({
  api: {
    dataflow: {
      uploadDataQuality: (...args: unknown[]) => mockUpload(...args),
      cancelDataQualityUpload: (...args: unknown[]) => mockCancel(...args),
    },
  },
}));

const file = new File(["{}"], "dqd_results.json", { type: "application/json" });

// jsdom has no randomUUID.
let mockIds = 0;
Object.defineProperty(globalThis.crypto ?? (globalThis.crypto = {} as Crypto), "randomUUID", {
  value: () => `upload-${++mockIds}`,
});

const startImport = (onClose: () => void = jest.fn()) => {
  const view = render(<DataQualityImportDialog dataset={{ id: "ds-1" } as any} file={file} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "DQD_IMPORT_DIALOG__IMPORT" }));
  return view;
};

beforeEach(() => jest.resetAllMocks());

it("stops the upload and tells the server when closed during the import", async () => {
  mockUpload.mockReturnValue(new Promise(() => undefined));
  mockCancel.mockResolvedValue({});
  const { unmount } = startImport();
  unmount();
  const [, , uploadId, signal] = mockUpload.mock.calls[0];
  expect(signal.aborted).toBe(true);
  expect(mockCancel).toHaveBeenCalledWith("ds-1", uploadId);
  await waitFor(() =>
    expect(mockSetFeedback).toHaveBeenCalledWith(expect.objectContaining({ message: "DQD_IMPORT_DIALOG__CANCELLED" }))
  );
});

it("cancels nothing when closed after the import", async () => {
  mockUpload.mockResolvedValue({ flowRunId: "run-1" });
  const onClose = jest.fn();
  const { unmount } = startImport(onClose);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  unmount();
  expect(mockCancel).not.toHaveBeenCalled();
});

it("cancels a failed upload, then sends the same file as a new one", async () => {
  mockUpload.mockRejectedValueOnce("Network Error").mockResolvedValueOnce({ flowRunId: "run-1" });
  mockCancel.mockResolvedValue({});
  const onClose = jest.fn();
  startImport(onClose);
  fireEvent.click(await screen.findByRole("button", { name: "DQD_IMPORT_DIALOG__TRY_AGAIN" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const [first, second] = mockUpload.mock.calls;
  expect(second[1]).toBe(first[1]);
  expect(second[2]).not.toBe(first[2]);
  expect(mockCancel.mock.calls).toEqual([["ds-1", first[2]]]);
});
