import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { datasetIdTag, PrefectAPI } from "../api/PrefectAPI.ts";
import { PrefectFlowName, PrefectTagNames } from "../const.ts";
import { scanUpload, type ScanResult } from "../../../_shared/upload/scan.ts";
import { getMaxUploadBytes } from "../../../_shared/upload/size.ts";

export const DQD_UPLOAD_TAG = "dqd_upload";
const NO_CDM_SCHEMA_OPTION = "no_cdm";

export const maxDqdUploadBytes = getMaxUploadBytes();

const formatMb = (bytes: number) => {
  const mb = bytes / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : Number(mb.toFixed(1))} MB`;
};

// English API text, as in the design; the portal shows its own translations.
export const DQD_UPLOAD_ERRORS = {
  type: "This file type isn't supported. Only this file type can be added: JSON.",
  size: `This file is too large. Files must be ${formatMb(maxDqdUploadBytes)} or smaller.`,
  empty: "This file is empty. Choose a file that contains data quality results.",
  name: "This file name isn't valid. Rename it using only letters, numbers, spaces, hyphens, underscores and periods.",
  corrupt: "This file can't be opened. It may be damaged or in a different format.",
  invalid:
    "This file doesn't contain data quality results. Upload the results file exported from the Data Quality Dashboard.",
  blocked: "This file is blocked. A possible threat was found, so the file wasn't uploaded.",
  "scan-unavailable":
    "We couldn't check this file for security threats right now, so it can't be uploaded. Please try again later.",
  "dataset-not-found": "This data source doesn't exist.",
  "not-no-cdm": "Data quality results can only be uploaded for a No CDM data source.",
} as const;

export type DqdUploadErrorCode = keyof typeof DQD_UPLOAD_ERRORS;

const STATUS: Partial<Record<DqdUploadErrorCode, number>> = {
  size: 413,
  "scan-unavailable": 503,
  "dataset-not-found": 404,
};

export class DqdUploadError extends Error {
  readonly status: number;

  constructor(readonly code: DqdUploadErrorCode) {
    super(DQD_UPLOAD_ERRORS[code]);
    this.status = STATUS[code] ?? 400;
  }
}

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  buffer: Uint8Array;
}

export interface Uploader {
  username: string;
  id: string;
}

const FILE_NAME = /^[A-Za-z0-9 ._-]+$/;
const JSON_TYPES = ["application/json", "application/octet-stream", ""];
const CATEGORIES = ["Plausibility", "Conformance", "Completeness"];
const CONTEXTS = ["Verification", "Validation"];
const isFlag = (value: unknown) => value === 0 || value === 1;
// Read by the history endpoints (DqdService), always as `[n]`.
const OVERVIEW_COUNTS = [
  "countOverallFailed",
  "countFailedCompleteness",
  "countFailedConformance",
  "countFailedPlausibility",
];

// Checked in the design's order, so a file only gets its first error.
export function checkDqdFile(file: UploadedFile | undefined) {
  if (!file || !/\.json$/i.test(file.originalname) || !JSON_TYPES.includes(file.mimetype)) {
    throw new DqdUploadError("type");
  }
  if (file.buffer.length > maxDqdUploadBytes) throw new DqdUploadError("size");
  if (file.buffer.length === 0) throw new DqdUploadError("empty");
  if (!FILE_NAME.test(file.originalname)) throw new DqdUploadError("name");
}

export function parseDqdResult(bytes: Uint8Array): string {
  let text: string;
  let data: unknown;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    data = JSON.parse(text);
  } catch {
    throw new DqdUploadError("corrupt");
  }
  if (!isDqdResult(data)) throw new DqdUploadError("invalid");
  return text;
}

// The sections DqdService reads, and the row fields Atlas filters and counts on.
// deno-lint-ignore no-explicit-any
function isDqdResult(data: any): boolean {
  const metadata = data?.Metadata?.[0];
  if (
    !Array.isArray(data?.CheckResults) || data.CheckResults.length === 0 ||
    !OVERVIEW_COUNTS.every((key) => Number.isFinite(data.Overview?.[key]?.[0]) && Array.isArray(data.Overview[key])) ||
    typeof metadata?.cdmReleaseDate !== "string" || Number.isNaN(Date.parse(metadata.cdmReleaseDate)) ||
    (metadata.dqdVersion != null && typeof metadata.dqdVersion !== "string")
  ) {
    return false;
  }
  return data.CheckResults.every(
    // deno-lint-ignore no-explicit-any
    (row: any) =>
      typeof row?.checkName === "string" && row.checkName.trim() !== "" &&
      typeof row.cdmTableName === "string" &&
      CATEGORIES.includes(row.category) &&
      CONTEXTS.includes(row.context) &&
      isFlag(row.failed) &&
      ["passed", "isError", "notApplicable"].every((key) => !(key in row) || isFlag(row[key])) &&
      ["subcategory", "checkLevel", "severity"].every((key) => row[key] == null || typeof row[key] === "string"),
  );
}

// The browser makes the upload ID, so it can cancel before it knows the run.
const uploadRun = (datasetId: string, uploadId: string | undefined, uploader: Uploader, fileName?: string) => ({
  flowName: PrefectFlowName.DQD,
  name: `DQD_upload_${datasetId}`,
  idempotencyKey: uploadId && `dqd_upload:${datasetId}:${uploadId}`,
  parameters: { options: { datasetId, uploadedBy: uploader.username, uploadedById: uploader.id, fileName } },
});

const scanError = (scan: ScanResult) =>
  scan.status === "infected" ? "blocked" : scan.status === "unavailable" ? "scan-unavailable" : undefined;

export class DqdUploadService {
  constructor(private scan: (bytes: Uint8Array) => Promise<ScanResult> = (bytes) => scanUpload(bytes)) {}

  /** Stores an uploaded DQD result as a completed run, so it is read like one. Returns the run id. */
  async upload(
    datasetId: string,
    file: UploadedFile | undefined,
    uploader: Uploader,
    token: string,
    uploadId?: string,
  ) {
    checkDqdFile(file);
    await this.assertNoCdmDataset(datasetId, token);

    const scan = await this.scan(file!.buffer);
    const error = scanError(scan);
    if (error) {
      console.error(`DQD upload ${file!.originalname} for dataset ${datasetId} refused: ${JSON.stringify(scan)}`);
      throw new DqdUploadError(error);
    }
    const text = parseDqdResult(file!.buffer);

    return await new PrefectAPI(token).createCompletedRunWithArtifact({
      ...uploadRun(datasetId, uploadId, uploader, file!.originalname),
      tags: [...PrefectTagNames.DQD, datasetIdTag(datasetId), DQD_UPLOAD_TAG],
      taskName: "upload_dqd_results",
      artifactKeySuffix: "dqd-output",
      artifactData: text,
      artifactDescription: "Uploaded DQD output stored as JSON",
    });
  }

  /**
   * Cancels an upload at any stage. Before its run exists, a cancelled run without
   * a result takes its place, so an upload still being checked stores nothing.
   */
  async cancel(datasetId: string, uploadId: string, uploader: Uploader, token: string) {
    const prefect = new PrefectAPI(token);
    const run = await prefect.createRunInState(uploadRun(datasetId, uploadId, uploader), "CANCELLED");
    if (run.state_type === "COMPLETED") await prefect.cancelFlowRun(run.id);
  }

  // Uploads are for No CDM only: CDM data sources run data quality themselves.
  private async assertNoCdmDataset(datasetId: string, token: string) {
    let dataset;
    try {
      dataset = await new PortalServerAPI(token).getDataset(datasetId);
    } catch (error) {
      // deno-lint-ignore no-explicit-any
      const status = (error as any)?.response?.status ?? (error as any)?.status;
      if (status === 404) throw new DqdUploadError("dataset-not-found");
      throw error;
    }
    if (!dataset) throw new DqdUploadError("dataset-not-found");
    if (dataset.schemaOption !== NO_CDM_SCHEMA_OPTION) throw new DqdUploadError("not-no-cdm");
  }
}
