import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";

// Same answer as analytics-svc gives for a dataset without a CDM.
const DATASET_HAS_NO_CDM = {
  status: 400,
  code: "DATASET_HAS_NO_CDM",
  message: "This dataset has no CDM.",
};

export class DatasetHasNoCdmError extends Error {
  readonly code = DATASET_HAS_NO_CDM.code;
  constructor() {
    super(DATASET_HAS_NO_CDM.message);
    this.name = "DatasetHasNoCdmError";
  }
}

/** True for our own error, and for the same answer from another service. */
export const isDatasetHasNoCdm = (error: unknown): boolean =>
  error instanceof DatasetHasNoCdmError ||
  (error as { response?: { data?: { code?: string } } })?.response?.data
      ?.code === DATASET_HAS_NO_CDM.code;

export const assertDatasetHasCdm = (
  dataset: { schemaName?: string | null },
): void => {
  if (dataset.schemaName == null) throw new DatasetHasNoCdmError();
};

export const errorHandler = (
  error: FastifyError,
  _req: FastifyRequest,
  res: FastifyReply,
) => {
  if (isDatasetHasNoCdm(error)) {
    return res.status(400).send(DATASET_HAS_NO_CDM);
  }
  // Fastify's default handling for everything else.
  return res.send(error);
};
