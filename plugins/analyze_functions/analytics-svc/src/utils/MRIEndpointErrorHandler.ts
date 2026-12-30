import { Logger } from "@alp/alp-base-utils";
import MRILoggedError from "./MRILoggedError";
import { sqlTranslationErrorDetails } from "../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";
let MRIlogger = Logger.CreateLogger("analytics-log");

export default function MRIEndpointErrorHandler({
    err,
    language,
}: {
    err: Error;
    language: string;
}): {
    logId: string;
    errorType: string;
    errorMessage: string;
    translationError?: { kind: string; construct?: string };
} {
    const logId = MRIlogger.error(err);
    const { name, message } = new MRILoggedError(logId, language);
    const response = {
        logId,
        errorType: name,
        errorMessage: message,
    };
    // A statement the SQL translator cannot handle: name the construct so the failure is
    // actionable without reading the server log. trexsql's streaming path rebuilds the error from
    // its message, so the details are also read from the message.
    const translationError = sqlTranslationErrorDetails(err);
    if (translationError) {
        return { ...response, translationError };
    }
    return response;
}
