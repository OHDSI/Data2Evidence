import { Logger } from "@alp/alp-base-utils";
import MRILoggedError from "./MRILoggedError";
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
    // actionable without reading the server log.
    const e = err as Error & { kind?: string; construct?: string };
    if (e?.name === "SqlTranslationError") {
        return {
            ...response,
            translationError: {
                kind: e.kind,
                ...(e.construct ? { construct: e.construct } : {}),
            },
        };
    }
    return response;
}
