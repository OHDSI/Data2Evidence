import { DbDialect } from "./const.ts";
import { WEBAPI_DATAMART_DATASET_TYPE } from "../_shared/dataset-types.ts";
import { getSnapshotConfigError } from "../_shared/webapi-datamart-config.ts";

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
  requestedType?: string,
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
  if (requestedType != null && requestedType !== WEBAPI_DATAMART_DATASET_TYPE) {
    return `A data mart of a WebAPI dataset must have the type ${WEBAPI_DATAMART_DATASET_TYPE}`;
  }
  return getSnapshotConfigError(snapshotCopyConfig, {
    allowCohortDefinitionId: true,
  });
}
