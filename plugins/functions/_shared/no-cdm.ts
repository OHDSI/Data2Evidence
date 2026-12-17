// deno-lint-ignore-file no-explicit-any
import { CDM_SCHEMA_OPTION } from "../portal/src/common/const.ts";

// Express and Fastify both answer with the error's statusCode.
export const assertHasCdm = (dataset: any) => {
  if (dataset.schemaOption === CDM_SCHEMA_OPTION.NO_CDM) {
    throw Object.assign(new Error("This dataset has no CDM."), { statusCode: 400 });
  }
};
