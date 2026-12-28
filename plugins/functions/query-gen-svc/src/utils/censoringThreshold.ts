const DEFAULT_CENSORING_THRESHOLD = 10;

/**
 * Normalises a censoring threshold to a number so the generated comparison is
 * numeric (never UPPER(?) with a text parameter). Accepts a number or a
 * numeric string; anything that is not a non-negative integer is rejected.
 */
export function toCensoringThreshold(value: unknown): number {
    const num =
        typeof value === "string" && value.trim() !== ""
            ? Number(value)
            : value;
    if (typeof num !== "number" || !Number.isInteger(num) || num < 0) {
        throw new Error("Invalid censoring threshold: expected a non-negative integer");
    }
    return num;
}

export function getCensoringThreshold(config: any): number {
    // TODO: discuss where the censoring threshold should be stored
    const minCohortSize = config?.chartOptions?.minCohortSize;
    const isBlank =
        minCohortSize === undefined ||
        minCohortSize === null ||
        (typeof minCohortSize === "string" && minCohortSize.trim() === "");
    if (isBlank || Number.isNaN(Number(minCohortSize))) {
        return DEFAULT_CENSORING_THRESHOLD;
    }
    return toCensoringThreshold(minCohortSize);
}
