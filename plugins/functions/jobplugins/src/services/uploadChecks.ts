import type { PortalServerAPI } from "../api/PortalServerAPI.ts";
import type { ScanResult } from "../../../_shared/upload/scan.ts";

// Checks shared by the data quality and data characterization uploads.

const FILE_NAME = /^[A-Za-z0-9 ._-]+$/;
const NO_CDM_SCHEMA_OPTION = "no_cdm";

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  buffer: Uint8Array;
}

export const isValidFileName = (name: string) => FILE_NAME.test(name);

export const formatMb = (bytes: number) => {
  const mb = bytes / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : Number(mb.toFixed(1))} MB`;
};

/** Logs the scan's result; returns why the file is refused, if it is. */
export function scanError(scan: ScanResult, upload: string, fileName: string, datasetId: string, user: string) {
  // Quoted, because the names are user input and must not split the log line.
  const file = `${upload} upload ${JSON.stringify(fileName)} for dataset ${datasetId}`;
  switch (scan.status) {
    case "infected":
      console.info(
        `[Data2Evidence][AUDITLOG][${Date.now()}] Blocked: ${file} matched malware signature ${scan.signature}. ` +
          `User: ${JSON.stringify(user)}`,
      );
      return "blocked";
    case "unavailable":
      console.error(`Refused, because it could not be scanned: ${file}: ${scan.reason}`);
      return "scan-unavailable";
    case "not-scanned":
      console.warn(`Accepted without a malware scan (CLAMAV_ENABLED is off): ${file}`);
  }
}

// deno-lint-ignore no-explicit-any
export const statusOf = (error: any) => error?.response?.status ?? error?.status;

/** Uploads are for No CDM only: data sources with a CDM run the jobs themselves. */
export async function noCdmError(datasetId: string, portal: PortalServerAPI) {
  let dataset;
  try {
    dataset = await portal.getDataset(datasetId);
  } catch (error) {
    if (statusOf(error) !== 404) throw error;
  }
  if (!dataset) return "dataset-not-found";
  return dataset.schemaOption === NO_CDM_SCHEMA_OPTION ? undefined : "has-cdm";
}
