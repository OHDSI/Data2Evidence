import { assertEquals } from "@std/assert";
import { scanUpload } from "./uploadScan.ts";

Deno.test("scanUpload skips scanning when it is off, and fails closed without a host", async () => {
  assertEquals(await scanUpload(new Uint8Array([1]), {}), { status: "not-scanned" });
  const result = await scanUpload(new Uint8Array([1]), { CLAMAV_ENABLED: "true" });
  assertEquals(result.status, "unavailable");
});
