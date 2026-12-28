import { Unzip, UnzipInflate } from "fflate";
import { getMaxUploadBytes } from "../../../_shared/upload/size.ts";
import { ACHILLES_TABLES, AchillesCsvChecker, type AchillesTable, CsvError } from "../utils/achillesCsv.ts";

export const maxDcUploadBytes = getMaxUploadBytes();
const MAX_UNPACKED_BYTES = 250 * 1024 * 1024;
// Small, so one step of a very compressed zip cannot unpack to much at once.
const ZIP_STEP_BYTES = 16 * 1024;

const formatMb = (bytes: number) => {
  const mb = bytes / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : Number(mb.toFixed(1))} MB`;
};

// English API text; the portal shows its own translations.
export const DC_UPLOAD_ERRORS = {
  type: "This file type isn't supported. Only these file types can be added: ZIP and CSV.",
  size: `This file is too large. Files must be ${formatMb(maxDcUploadBytes)} or smaller.`,
  "unpacked-size": `This file is too large. Its content must be ${formatMb(MAX_UNPACKED_BYTES)} or smaller.`,
  empty: "This file is empty. Choose a file that contains data characterization results.",
  name: "This file name isn't valid. Rename it using only letters, numbers, spaces, hyphens, underscores and periods.",
  corrupt: "This file can't be opened. It may be damaged or in a different format.",
  invalid:
    "This file doesn't contain data characterization results. Upload the results file exported from Achilles.",
  missing: "Some Achilles tables are missing.",
  blocked: "This file is blocked. A possible threat was found, so the file wasn't uploaded.",
  "scan-unavailable":
    "We couldn't check this file for security threats right now, so it can't be uploaded. Please try again later.",
  "dataset-not-found": "This data source doesn't exist.",
  unsupported: "Data characterization results can't be uploaded for this type of data source.",
  "no-vocabulary": "There is no shared vocabulary yet. Add a data source with a vocabulary first.",
  busy: "Data characterization is still running for this data source. Try again when it has finished.",
} as const;

export type DcUploadErrorCode = keyof typeof DC_UPLOAD_ERRORS;

const STATUS: Partial<Record<DcUploadErrorCode, number>> = {
  size: 413,
  "unpacked-size": 413,
  "scan-unavailable": 503,
  "dataset-not-found": 404,
  "no-vocabulary": 409,
  busy: 409,
};

export class DcUploadError extends Error {
  readonly status: number;

  constructor(readonly code: DcUploadErrorCode, readonly missing?: AchillesTable[]) {
    super(DC_UPLOAD_ERRORS[code]);
    this.status = STATUS[code] ?? 400;
  }
}

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  buffer: Uint8Array;
}

/** Where a table's CSV is: the uploaded file, and the entry inside it when that file is a zip. */
export interface TableLocation {
  file: string;
  entry?: string;
}
export type DcTables = Record<AchillesTable, TableLocation>;

const FILE_NAME = /^[A-Za-z0-9 ._-]+$/;
const GENERIC_TYPES = ["application/octet-stream", ""];
const MIME_TYPES: Record<string, string[]> = {
  // Windows reports a CSV as an Excel file.
  csv: ["text/csv", "application/csv", "text/plain", "application/vnd.ms-excel", ...GENERIC_TYPES],
  zip: ["application/zip", "application/x-zip-compressed", ...GENERIC_TYPES],
};
const extensionOf = (name: string) => name.split(".").pop()!.toLowerCase();

/** One zip, or only CSVs. Checked in the design's order, so an upload only gets its first error. */
export function checkDcFiles(files: UploadedFile[] | undefined) {
  if (
    !files?.length ||
    files.some((file) => !MIME_TYPES[extensionOf(file.originalname)]?.includes(file.mimetype)) ||
    (files.length > 1 && files.some((file) => extensionOf(file.originalname) === "zip"))
  ) {
    throw new DcUploadError("type");
  }
  if (files.reduce((total, file) => total + file.buffer.length, 0) > maxDcUploadBytes) throw new DcUploadError("size");
  if (files.some((file) => file.buffer.length === 0)) throw new DcUploadError("empty");
  if (files.some((file) => !FILE_NAME.test(file.originalname))) throw new DcUploadError("name");
}

/** Checks the content and says where each of the three tables is. */
export function findAchillesTables(files: UploadedFile[], maxUnpackedBytes = MAX_UNPACKED_BYTES): DcTables {
  const found: Partial<DcTables> = {};
  const add = (table: AchillesTable, location: TableLocation) => {
    if (found[table]) throw new DcUploadError("invalid");
    found[table] = location;
  };
  try {
    for (const { originalname, buffer } of files) {
      if (extensionOf(originalname) === "zip") {
        readZip(buffer, maxUnpackedBytes, (entry, table) => add(table, { file: originalname, entry }));
        continue;
      }
      const checker = new AchillesCsvChecker();
      checker.push(buffer);
      checker.finish();
      if (!checker.table) throw new DcUploadError("invalid");
      add(checker.table, { file: originalname });
    }
  } catch (error) {
    throw error instanceof CsvError ? new DcUploadError(error.code) : error;
  }
  const missing = ACHILLES_TABLES.filter((table) => !found[table]);
  if (missing.length === ACHILLES_TABLES.length) throw new DcUploadError("invalid");
  if (missing.length > 0) throw new DcUploadError("missing", missing);
  return found as DcTables;
}

// Folders, hidden files and what macOS adds are not part of the export.
const isCsvEntry = (name: string) =>
  /\.csv$/i.test(name) && !name.split("/").some((part) => part.startsWith(".") || part === "__MACOSX");

// The end record is only missing when the zip was cut off, or isn't a zip.
function hasEndRecord(zip: Uint8Array) {
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x05 && zip[i + 3] === 0x06) return true;
  }
  return false;
}

function readZip(zip: Uint8Array, maxUnpackedBytes: number, onTable: (entry: string, table: AchillesTable) => void) {
  if (!hasEndRecord(zip)) throw new DcUploadError("corrupt");
  let unpacked = 0;
  let open = 0;
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (entry) => {
    if (!isCsvEntry(entry.name)) return;
    const checker = new AchillesCsvChecker();
    open++;
    entry.ondata = (error, chunk, final) => {
      if (error) throw error;
      unpacked += chunk.length;
      if (unpacked > maxUnpackedBytes) throw new DcUploadError("unpacked-size");
      checker.push(chunk);
      if (!final) return;
      checker.finish();
      open--;
      if (checker.table) onTable(entry.name, checker.table);
    };
    entry.start();
  };
  try {
    for (let i = 0; i < zip.length; i += ZIP_STEP_BYTES) {
      unzip.push(zip.subarray(i, i + ZIP_STEP_BYTES), i + ZIP_STEP_BYTES >= zip.length);
    }
  } catch (error) {
    if (error instanceof CsvError || error instanceof DcUploadError) throw error;
    throw new DcUploadError("corrupt");
  }
  if (open > 0) throw new DcUploadError("corrupt");
}
