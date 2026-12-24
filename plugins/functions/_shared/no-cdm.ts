// deno-lint-ignore-file no-explicit-any
import { CDM_SCHEMA_OPTION } from "../portal/src/common/const.ts";

export const NO_CDM_RESPONSE = {
  code: "NO_CDM",
  message: "This dataset has no CDM.",
} as const;

export class NoCdmError extends Error {
  readonly statusCode = 400;

  constructor() {
    super(NO_CDM_RESPONSE.message);
  }
}

// These have no WebAPI source of their own, so uploaded Achilles results go into a
// cache of the dataset. hana__non_omop has a schema, but not an OMOP one.
export const keepsUploadedResultsInCache = (
  dataset: { schemaOption?: string | null; type?: string | null } | null | undefined,
): boolean =>
  dataset?.schemaOption === CDM_SCHEMA_OPTION.NO_CDM ||
  dataset?.type === "hana__non_omop";

export const assertHasCdm = (dataset: any) => {
  if (dataset.schemaOption === CDM_SCHEMA_OPTION.NO_CDM) {
    throw new NoCdmError();
  }
};
