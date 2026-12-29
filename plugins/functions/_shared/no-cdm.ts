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

export const assertHasCdm = (dataset: any) => {
  if (dataset.schemaOption === CDM_SCHEMA_OPTION.NO_CDM) {
    throw new NoCdmError();
  }
};
