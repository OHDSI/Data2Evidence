import { assertEquals } from "@std/assert";
import { DEFAULT_MAX_FILE_SIZE_MB, getMaxUploadBytes } from "./uploadSize.ts";
import { getScannerConfig, isScanningEnabled, scanUpload } from "./uploadScan.ts";

const MB = 1024 * 1024;

Deno.test("getMaxUploadBytes reads RESOURCE_UPLOAD_MAX_FILE_SIZE_MB, defaulting to 25 MB", () => {
  assertEquals(getMaxUploadBytes(undefined), DEFAULT_MAX_FILE_SIZE_MB * MB);
  assertEquals(getMaxUploadBytes("2.5"), Math.floor(2.5 * MB));
  assertEquals(getMaxUploadBytes("-1"), DEFAULT_MAX_FILE_SIZE_MB * MB);
});

Deno.test("scanner settings come from the given env, scanning off unless CLAMAV_ENABLED=true", () => {
  assertEquals(isScanningEnabled({}), false);
  assertEquals(isScanningEnabled({ CLAMAV_ENABLED: " TRUE " }), true);
  assertEquals(getScannerConfig({ CLAMAV_HOST: " clamav ", CLAMAV_PORT: "1234" }), {
    host: "clamav",
    port: 1234,
    timeoutMs: 60_000,
  });
  assertEquals(getScannerConfig({}), { host: "", port: 3310, timeoutMs: 60_000 });
});

Deno.test("scanUpload skips scanning when it is off, and fails closed without a host", async () => {
  assertEquals(await scanUpload(new Uint8Array([1]), {}), { status: "not-scanned" });
  const result = await scanUpload(new Uint8Array([1]), { CLAMAV_ENABLED: "true" });
  assertEquals(result.status, "unavailable");
});
