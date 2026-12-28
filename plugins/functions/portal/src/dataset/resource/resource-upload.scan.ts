import { env } from "../../env.ts";
import {
  getScannerConfig as getSharedScannerConfig,
  isScanningEnabled as isSharedScanningEnabled,
  type ScannerConfig,
  type ScanResult,
  scanUpload,
} from "../../../../_shared/upload/scan.ts";

export { parseScanReply, scanFile } from "../../../../_shared/upload/scan.ts";
export type { Connect, ScannerConfig, ScannerConnection, ScanResult } from "../../../../_shared/upload/scan.ts";

// Shown when a scan blocks or can't scan an upload. English only, like other
// portal API errors; the Add file dialog shows its own translated messages.
export const BLOCKED_MESSAGE =
  "This file can't be added because we found a potential security threat. Check the file or choose a different one.";
export const SCAN_UNAVAILABLE_MESSAGE =
  "We couldn't check this file for security threats right now, so it can't be uploaded. Please try again later.";

export const isScanningEnabled = (): boolean => isSharedScanningEnabled(env);

export const getScannerConfig = (): ScannerConfig => getSharedScannerConfig(env);

// Scans an upload if this deployment has switched scanning on.
export const scanResource = (content: Uint8Array): Promise<ScanResult> => scanUpload(content, env);
