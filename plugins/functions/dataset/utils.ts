import { DbDialect } from "./const.ts";

// A snapshot config may only narrow a data mart to chosen tables and columns.
const DATAMART_CONFIG_KEYS = new Set(["tableConfig", "table_config"]);

// Why a data mart cannot be created from this parent, or null when it can.
// Checked before any row is written.
export function getDatamartCreationError(
  parent: {
    type?: string;
    dialect?: string;
    schemaName?: string;
    resultsSchemaName?: string;
  },
  snapshotCopyConfig: unknown,
): string | null {
  if (parent.type !== "webapi") {
    return "Data marts can only be created from WebAPI datasets";
  }
  if (parent.dialect === DbDialect.Hana) {
    return "Data marts cannot be created from HANA datasets";
  }
  const schemaName = parent.schemaName?.trim();
  if (!schemaName) {
    return "The dataset has no CDM schema to copy";
  }
  const resultsSchemaName = parent.resultsSchemaName?.trim();
  if (
    !resultsSchemaName ||
    resultsSchemaName.toLowerCase() === schemaName.toLowerCase()
  ) {
    return "The dataset needs a results schema that differs from its CDM schema";
  }
  if (
    snapshotCopyConfig != null &&
    (typeof snapshotCopyConfig !== "object" ||
      Object.keys(snapshotCopyConfig).some((k) => !DATAMART_CONFIG_KEYS.has(k)))
  ) {
    return "Patient and date filters are not supported for WebAPI data marts";
  }
  return null;
}
