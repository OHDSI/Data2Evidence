import { sanitizeIdForCacheId } from "../../../_shared/cache-id.ts";

// Data characterization for webapi datasets writes its Achilles tables into the
// dataset's own results schema on the SOURCE database. A TrexConnection defaults
// to the DuckDB cache alias, which does not hold those tables, so the schema has
// to be qualified with the source-database catalog (`<databaseCode>__srcdb`) —
// the same convention CohortEndpoint uses for webapi cohort tables. This applies
// to BigQuery too: analytics-svc routes ordinary CDM reads to the cache to avoid
// billing live queries, but DC results exist only on the source.
export const resolveDcResultsSchema = ({
    isTrexConnection,
    useSourceConnection,
    databaseCode,
    resultsSchema,
}: {
    isTrexConnection: boolean;
    useSourceConnection: boolean;
    databaseCode: string;
    resultsSchema: string;
}): string => {
    if (!isTrexConnection || !useSourceConnection || !databaseCode) {
        return resultsSchema;
    }
    return `${databaseCode}__srcdb.${resultsSchema}`;
};

// An uploaded result can use another dataset's vocabulary, stored as `<catalog>.<schema>`.
export const resolveDcVocabSchema = (
    isTrexConnection: boolean,
    cacheId: string,
    vocabSchema: string
): string =>
    isTrexConnection && !vocabSchema.includes(".")
        ? `${cacheId}.${vocabSchema}`
        : vocabSchema;

/**
 * The cache with a No CDM dataset's uploaded results, or null when the request
 * is anything other than reading those results.
 */
export const noCdmResultsCache = (
    req: { method: string; originalUrl: string },
    datasetId: string
): string | null => {
    const cacheId = sanitizeIdForCacheId(datasetId);
    const path = req.originalUrl.split("?")[0];
    const isResultsRead =
        req.method === "GET" &&
        new RegExp(
            `^/analytics-svc/api/services/data-characterization/${cacheId}/\\w+(\\.\\w+)?/dc_results/[A-Za-z]+(/\\d+)?$`
        ).test(path);
    return isResultsRead ? cacheId : null;
};
