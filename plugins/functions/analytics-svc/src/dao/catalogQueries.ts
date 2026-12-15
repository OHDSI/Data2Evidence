/**
 * Catalog (metadata) lookups for the analytics database, one implementation per
 * engine. "trex" is the DuckDB engine that fronts PostgreSQL, BigQuery and
 * Snowflake sources; "hana" is a direct HANA connection. The SQL is handed to
 * the connection as written, with no translation of catalog names.
 */

export type CatalogEngine = "trex" | "hana";

export interface CatalogQuery {
    sql: string;
    params: { value: string }[];
}

/** Whether a schema exists. On Trex it is looked up in the source database. */
export function schemaExistsQuery(
    engine: CatalogEngine,
    databaseName: string,
    schemaName: string
): CatalogQuery {
    if (engine === "trex") {
        return {
            sql: `
                select
                    schema_name as SCHEMA_NAME
                from
                    information_schema.schemata
                where
                    catalog_name =?
                    and schema_name =?`,
            // Use direct_connection_suffix instead of databaseName as checking if schema exists is only used in the context of the source database
            params: [
                { value: `${databaseName}__srcdb` },
                { value: schemaName },
            ],
        };
    }
    return {
        sql: `SELECT SCHEMA_NAME FROM SCHEMAS WHERE SCHEMA_NAME=?`,
        params: [{ value: schemaName }],
    };
}

/** The tables of a schema except the Liquibase bookkeeping tables. */
export function schemaTablesQuery(
    engine: CatalogEngine,
    databaseName: string,
    schemaName: string
): CatalogQuery {
    if (engine === "trex") {
        return {
            sql: `
                SELECT table_name as TABLE_NAME from information_schema.tables 
                WHERE
                    table_catalog=?
                    AND table_schema=?
                    AND (TABLE_NAME NOT IN ('databasechangelog', 'databasechangeloglock'));`,
            params: [{ value: databaseName }, { value: schemaName }],
        };
    }
    return {
        sql: `
                SELECT TABLE_NAME FROM SYS.M_TABLES
                WHERE 
                  SCHEMA_NAME=?
                  AND (TABLE_NAME NOT IN ('DATABASECHANGELOG', 'DATABASECHANGELOGLOCK'));`,
        params: [{ value: schemaName }],
    };
}

/**
 * Nullability, primary key and foreign key flags for the columns of `tables`.
 * Rows carry SCHEMA_NAME, TABLE_NAME, COLUMN_NAME, IS_NULLABLE, IS_PRIMARY_KEY
 * and IS_FOREIGN_KEY; a key flag of "NoValue" means the column is not a key.
 */
export function tableColumnMetadataQuery(
    engine: CatalogEngine,
    databaseName: string,
    schemaName: string,
    tables: string[]
): CatalogQuery {
    if (engine === "trex") {
        const placeholders = tables
            .map((_, index) => `$${index + 3}`)
            .join(", ");
        return {
            sql: `
                    SELECT
                        c.table_schema as "SCHEMA_NAME",
                        c.table_name as "TABLE_NAME",
                        c.column_name as "COLUMN_NAME",
                        case
                            when c.is_nullable = 'YES' then 'TRUE'
                            else 'FALSE'
                        end as "IS_NULLABLE",
                        case
                            when tc.constraint_type = 'PRIMARY KEY' then 'TRUE'
                            else 'NoValue'
                        end as "IS_PRIMARY_KEY",
                        case
                            when tc.constraint_type = 'FOREIGN KEY' then 'TRUE'
                            else 'NoValue'
                        end as "IS_FOREIGN_KEY"
                    FROM
                        information_schema.columns as c
                        LEFT JOIN information_schema.key_column_usage AS kcu ON (
                            kcu.table_name = c.table_name
                            AND kcu.table_catalog = c.table_catalog
                            AND kcu.table_schema = c.table_schema
                            AND kcu.column_name = c.column_name
                        )
                        LEFT JOIN information_schema.constraint_column_usage AS ccu ON (
                            ccu.table_name = c.table_name
                            AND ccu.table_catalog = c.table_catalog
                            AND ccu.table_schema = c.table_schema
                            AND ccu.column_name = c.column_name
                        )
                        left join information_schema.table_constraints AS tc ON (
                            tc.constraint_name = kcu.constraint_name
                            AND tc.table_catalog = kcu.table_catalog
                            AND tc.table_schema = kcu.table_schema
                        )
                    where
                        c.table_catalog = $1
                        and c.table_schema = $2
                        and c.table_name IN (${placeholders})
                `,
            // Use direct_connection_suffix instead of databaseName as snapshot metadata like NOT NULL, PKEY, FKEY is missing in cache.
            // Therefore querying the direct database for this information is required
            params: [
                { value: `${databaseName}__srcdb` },
                { value: schemaName },
                ...tables.map((table) => ({ value: table })),
            ],
        };
    }
    // `$n` markers in the IN list are kept as they were; HANA binds `?`.
    const placeholders = tables
        .map((_, index) => `$${index + 2}`)
        .join(", ");
    return {
        sql: `SELECT tc.SCHEMA_NAME, tc.TABLE_NAME, tc.COLUMN_NAME, tc.IS_NULLABLE, c.IS_PRIMARY_KEY, rc.COLUMN_NAME AS IS_FOREIGN_KEY FROM SYS.TABLE_COLUMNS AS tc LEFT JOIN SYS."CONSTRAINTS" AS c ON (tc.TABLE_NAME=c.TABLE_NAME AND tc.SCHEMA_NAME=c.SCHEMA_NAME AND tc.COLUMN_NAME=c.COLUMN_NAME) LEFT JOIN SYS."REFERENTIAL_CONSTRAINTS" AS rc ON (tc.TABLE_NAME=rc.TABLE_NAME AND tc.SCHEMA_NAME=rc.SCHEMA_NAME AND tc.COLUMN_NAME=rc.COLUMN_NAME) WHERE tc.SCHEMA_NAME = ? AND tc.TABLE_NAME IN (${placeholders});`,
        params: [
            { value: schemaName },
            ...tables.map((table) => ({ value: table })),
        ],
    };
}
