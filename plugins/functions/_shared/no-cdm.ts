// deno-lint-ignore-file no-explicit-any

export const CDM_SCHEMA_OPTION = {
  CREATE_CDM: "create_cdm",
  NO_CDM: "no_cdm",
  CUSTOM_CDM: "custom_cdm",
  EXISTING_CDM: "existing_cdm",
  FHIR: "fhir",
} as const;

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

export const assertHasCdm = (dataset: any) => {
  if (dataset.schemaOption === CDM_SCHEMA_OPTION.NO_CDM) {
    throw new NoCdmError();
  }
};
