// deno-lint-ignore-file no-explicit-any
import { CDM_SCHEMA_OPTION } from "../portal/src/common/const.ts";

export const assertHasCdm = (dataset: any) => {
  if (dataset.schemaOption === CDM_SCHEMA_OPTION.NO_CDM) {
    throw Object.assign(new Error("This dataset has no CDM."), {
      statusCode: 400,
      code: "DATASET_HAS_NO_CDM",
    });
  }
};

// For Express. Fastify needs no handler: it uses the error's statusCode and code.
export const noCdmErrorHandler = (error: any, _req: any, res: any, next: any) => {
  if (error.code !== "DATASET_HAS_NO_CDM") return next(error);
  res.status(400).json({ code: error.code, message: error.message });
};
