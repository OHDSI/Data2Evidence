import * as PapaParse from "papaparse";

/**
 * Helpers for the CSV a user uploads as the concept mapping source (#3624).
 */

/** "512 B", "100 KB", "2.4 MB": 1 KB = 1024 bytes, as the server file list and the portal resource upload (#3508) use. */
export function formatFileSize(bytes?: number): string | undefined {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) return undefined;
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

/** The CSV has no content: 0 bytes, or only blank lines and spaces (#3624). */
export class EmptyCsvFileError extends Error {
  constructor() {
    super("The file is empty");
    this.name = "EmptyCsvFileError";
  }
}

/**
 * Reads and parses a CSV file in the browser, as CsvReader did. Rejects with
 * EmptyCsvFileError when the file has no content, and with an Error when it can't be read
 * or has no columns.
 */
export function readCsvFile(
  file: File,
  parseOptions: PapaParse.ParseConfig = { header: true, skipEmptyLines: true },
  fileEncoding?: string
): Promise<PapaParse.ParseResult<Record<string, any>>> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("The file could not be read"));
    reader.onload = () => {
      try {
        if ((reader.result as string).trim() === "") {
          reject(new EmptyCsvFileError());
          return;
        }
        const result = PapaParse.parse<Record<string, any>>(reader.result as string, parseOptions);
        if (!result.meta.fields || result.meta.fields.length === 0) {
          reject(new Error("The file has no columns"));
          return;
        }
        resolve(result);
      } catch (error) {
        reject(error);
      }
    };
    reader.readAsText(file, fileEncoding);
  });
}

/** Saves a base64-encoded file under its original name (the node-file download returns base64). */
export function saveBase64File(fileName: string, base64: string, contentType?: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: contentType || "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
