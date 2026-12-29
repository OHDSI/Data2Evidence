/**
 * Helpers for files uploaded to ETL nodes (#3624).
 *
 * The messages follow the wording style agreed for data source uploads
 * (#3508). They are placeholders until UX confirms the ETL copy.
 */

export const NODE_FILE_MESSAGES = {
  // The error card's title, from the #3624 design. The reason below it is one of the messages here.
  errorTitle: "Upload failed.",
  typeNotSupported: (supportedTypes: string) =>
    `This file type isn't supported. Only these file types can be added: ${supportedTypes}.`,
  uploadFailed: "This file couldn't be uploaded. Try again, or choose a different file.",
  removeFailed: "This file couldn't be removed. Try again later.",
  downloadFailed: "This file couldn't be downloaded. Try again later.",
  // The file changed but the dataflow couldn't be saved; the user can save it later.
  saveFailed: "Your change couldn't be saved. Save the dataflow to try again.",
  // The files stored on a node couldn't be listed.
  listFailed: "The uploaded files couldn't be loaded. Try again later.",
};

/** "512 B", "100 KB", "2.4 MB": 1 KB = 1024 bytes, as the server file list and the portal resource upload (#3508) use. */
export function formatFileSize(bytes?: number): string | undefined {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return undefined;
  }
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/**
 * The storage list gives sizes already formatted, 1024-based ("4.5 MB", "33 B").
 * Turns one back into bytes (approximately) so it can be shown like the others.
 */
export function bytesFromStorageSize(size?: string): number | undefined {
  const match = /^([0-9.]+)\s*(B|KB|MB|GB)$/i.exec((size ?? "").trim());
  if (!match) return undefined;
  const power = ["B", "KB", "MB", "GB"].indexOf(match[2].toUpperCase());
  return Math.round(parseFloat(match[1]) * Math.pow(1024, power));
}

/**
 * Saves a base64-encoded file under its original name, as returned by
 * `GET dataflow/node/file` (the storage service base64-encodes it, so binary
 * files such as .ppt arrive intact).
 */
export function saveBase64File(fileName: string, base64: string, contentType?: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const blob = new Blob([bytes], { type: contentType || "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Let the browser start the download before the URL is released.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
