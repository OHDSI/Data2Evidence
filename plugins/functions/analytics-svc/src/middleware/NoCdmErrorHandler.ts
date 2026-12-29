import type { ErrorRequestHandler } from "express";
import { NoCdmError, NO_CDM_RESPONSE } from "../../../_shared/no-cdm.ts";

export const noCdmErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
    if (!(err instanceof NoCdmError)) {
        return next(err);
    }
    res.status(err.statusCode).json(NO_CDM_RESPONSE);
};
