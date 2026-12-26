import { translateHanaToDuckdb } from "../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";

/**
 * The `duckdb` translation callback handed to trexsql's `getConnection`. trexsql calls it inside
 * the query's try/catch, so a translation error (SqlTranslationError) fails that query only.
 */
export const createTrexParseSql =
    (directConnectionAlias: string) =>
    (
        temp: string,
        schemaName: string,
        vocabSchemaName: string,
        resultsSchemaName: string,
        parameters: any
    ): string => {
        // $$$$SCHEMA$$$$ is the replacement, but will appear in the string as $$SCHEMA$$
        temp = temp.replace(
            /\$\$SCHEMA_DIRECT_CONN\$\$./g,
            `${directConnectionAlias}.$$$$SCHEMA$$$$.`
        );
        return translateHanaToDuckdb(
            temp,
            schemaName,
            vocabSchemaName,
            resultsSchemaName,
            parameters
        );
    };
