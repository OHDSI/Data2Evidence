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

export const scanError = (scan: ScanResult) =>
  scan.status === "infected" ? "blocked" : scan.status === "unavailable" ? "scan-unavailable" : undefined;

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
