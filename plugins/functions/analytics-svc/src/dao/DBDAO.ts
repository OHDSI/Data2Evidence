import { Logger, Connection as connLib } from "@alp/alp-base-utils";
import ConnectionInterface = connLib.ConnectionInterface;
import CreateLogger = Logger.CreateLogger;
import {
    SnapshotTableMetadata,
    SnapshotColumnMetadata,
    SnapshotSchemaMetadata,
} from "../utils/DBSvcTypes";
import { ANALYTICS_DB_DIALECTS } from "../types";

const logger = CreateLogger("analytics-log");

type MetadataColumnResult = {
    COLUMN_NAME: string;
    TABLE_NAME: string;
    IS_NULLABLE: string;
    IS_PRIMARY_KEY: string;
    IS_FOREIGN_KEY: string;
};

export class DBDAO {
    public connection: ConnectionInterface;

    constructor(conn: ConnectionInterface) {
        this.connection = conn;
    }

    public getCDMVersion = async (databaseCode: string, schemaName: string, dialect: string): Promise<string> => {
        // A pooled Trex connection can miss schemas created after its ATTACH (e.g. a
        // new dataset), so clear the cache first, mirroring checkIfSchemaExists.
        await this._clearTrexSchemaCache(dialect);
        let sqlQuery;
        if (dialect === ANALYTICS_DB_DIALECTS.HANA)
            sqlQuery = `SELECT CDM_VERSION FROM ${schemaName}.CDM_SOURCE`;
        else
            sqlQuery = `SELECT CDM_VERSION FROM ${databaseCode}.${schemaName}.CDM_SOURCE`;
        return new Promise((resolve, reject) => {
            this.connection.executeQuery(
                sqlQuery,
                [],
                (err: any, result: string) => {
                    if (err) {
                        logger.info(err);
                        return reject(err);
                    } else {
                        resolve(result);
                    }
                }
            );
        });
    };

    /**
     * The tables present in a schema, for checking prerequisites before an
     * analysis is submitted.
     *
     * Delegates to the snapshot listing rather than repeating its SQL: that one
     * already picks information_schema or SYS.M_TABLES by connection type and
     * binds its parameters. Names come back in the source's own casing —
     * lowercase from postgres, uppercase from HANA — so compare them
     * case-insensitively.
     */
    public getSchemaTableNames = async (
        databaseName: string,
        schemaName: string,
        dialect: string
    ): Promise<string[]> => {
        // Same reason as getCDMVersion: a pooled Trex connection can miss a
        // schema created after its ATTACH, which would read as "no tables".
        await this._clearTrexSchemaCache(dialect);
        return this.getSnapshotSchemaTables(databaseName, schemaName);
    };

    /**
     * Whether a table holds at least one row.
     *
     * Existence, not cardinality: the callers only need to tell an empty table
     * from a populated one, and COUNT(*) over OBSERVATION_PERIOD would make
     * every DQD or DC submission pay for a full scan of one of the largest
     * tables in the CDM — worst on the direct HANA path, which does not go
     * through the cache.
     *
     * `tableName` is interpolated because it names a table, which cannot be
     * bound as a parameter. Callers pass a fixed name from their own list —
     * never anything from a request.
     */
    public tableHasRows = async (
        databaseCode: string,
        schemaName: string,
        tableName: string,
        dialect: string
    ): Promise<boolean> => {
        const qualified =
            dialect === ANALYTICS_DB_DIALECTS.HANA
                ? `${schemaName}.${tableName}`
                : `${databaseCode}.${schemaName}.${tableName}`;
        return new Promise((resolve, reject) => {
            this.connection.executeQuery(
                `SELECT 1 AS PRESENT FROM ${qualified} LIMIT 1`,
                [],
                (err: any, result: any) => {
                    if (err) {
                        logger.info(err);
                        return reject(err);
                    }
                    resolve((result?.length ?? 0) > 0);
                }
            );
        });
    };

    private _clearTrexSchemaCache = async (
        dialect: string
    ): Promise<boolean> => {
        return new Promise((resolve, reject) => {
            if (this.connection.constructor.name === "TrexConnection") {
                let sql;
                switch (dialect) {
                    case ANALYTICS_DB_DIALECTS.BIGQUERY:
                        sql = "CALL bigquery_clear_cache();";
                        break;
                    case ANALYTICS_DB_DIALECTS.HANA:
                        // HANA has no Trex ATTACH cache to clear.
                        return resolve(true);
                    case ANALYTICS_DB_DIALECTS.POSTGRES:
                    case "postgres":
                    default:
                        // Trex is postgres-backed by default; clear that cache even for
                        // an unknown/undefined dialect so new schemas become visible.
                        sql = "CALL postgres_clear_cache();";
                }

                this.connection.executeQuery(
                    sql,
                    [],
                    (err: any, result: string) => {
                        if (err) {
                            logger.info(err);
                            return reject(err);
                        } else {
                            resolve(true);
                        }
                    }
                );
            } else {
                // do nothing
                resolve(true);
            }
        });
    };

    public checkIfSchemaExists = async (
        databaseName: string,
        schemaName: string,
        dialect: string
    ): Promise<boolean> => {
        // This is currently required as __srcdb connections in trex sql is not aware of schemas created after its ATTACH
        await this._clearTrexSchemaCache(dialect);
        return new Promise((resolve, reject) => {
            let sql, sqlParams;
            if (this.connection.constructor.name === "TrexConnection") {
                sql = `
                select
                    schema_name as SCHEMA_NAME
                from
                    information_schema.schemata
                where
                    catalog_name =?
                    and schema_name =?`;
                // Use direct_connection_suffix instead of databaseName as checking if schema exists is only used in the context of the source database
                sqlParams = [
                    { value: `${databaseName}__srcdb` },
                    { value: schemaName },
                ];
            } else {
                sql = `SELECT SCHEMA_NAME FROM SCHEMAS WHERE SCHEMA_NAME=?`;
                sqlParams = [{ value: schemaName }];
            }
            this.connection.executeQuery(
                sql,
                sqlParams,
                (err: any, result: string) => {
                    if (err) {
                        logger.info(err);
                        return reject(err);
                    } else {
                        if (result.length > 0) {
                            resolve(true);
                        } else {
                            resolve(false);
                        }
                    }
                }
            );
        });
    };

    // Get snapshot schema metadata
    public getSnapshotSchemaMetadata = (
        databaseName: string,
        schemaName: string
    ) => {
        return new Promise(async (resolve, reject) => {
            try {
                // Same source catalog as getSnapshotSchemaTableMetadata below: the source
                // database is attached as `<databaseName>__srcdb`, and no catalog named
                // `<databaseName>` exists, so listing under the bare name finds no tables.
                // Non-Trex (HANA) connections ignore the catalog.
                const tables: string[] = await this.getSnapshotSchemaTables(
                    `${databaseName}__srcdb`,
                    schemaName
                );

                const snapshotSchemaMetadata =
                    await this.getSnapshotSchemaTableMetadata(
                        databaseName,
                        schemaName,
                        tables
                    );
                resolve(snapshotSchemaMetadata);
            } catch (err) {
                reject(err);
            }
        });
    };

    // Gets all the tables except DATABASECHANGELOG and DATABASECHANGELOGLOCK for schema
    private getSnapshotSchemaTables = (
        databaseName: string,
        schemaName: string
    ) => {
        return new Promise<string[]>((resolve, reject) => {
            let sql, sqlParams;
            if (this.connection.constructor.name === "TrexConnection") {
                sql = `
                SELECT table_name as TABLE_NAME from information_schema.tables 
                WHERE
                    table_catalog=?
                    AND table_schema=?
                    AND (TABLE_NAME NOT IN ('databasechangelog', 'databasechangeloglock'));`;
                sqlParams = [{ value: databaseName }, { value: schemaName }];
            } else {
                sql = `
                SELECT TABLE_NAME FROM SYS.M_TABLES
                WHERE 
                  SCHEMA_NAME=?
                  AND (TABLE_NAME NOT IN ('DATABASECHANGELOG', 'DATABASECHANGELOGLOCK'));`;
                sqlParams = [{ value: schemaName }];
            }
            this.connection.executeQuery(
                sql,
                sqlParams,
                (err: any, result: any) => {
                    if (err) {
                        reject(err);
                    } else {
                        logger.info(
                            `Retrieved schema snapshot tables for Schema: ${schemaName}`
                        );
                        const tables: string[] = [];
                        result.forEach((elem: { TABLE_NAME: string }) => {
                            tables.push(elem["TABLE_NAME"]);
                        });
                        resolve(tables);
                    }
                }
            );
        });
    };

    // Gets the metadata of the table in the schema, this is for the frontend to know which column is essential for copying, e.g if a column is a primary key, it must be copied in the snapshot
    private getSnapshotSchemaTableMetadata = (
        databaseName: string,
        schemaName: string,
        tables: string[]
    ) => {
        return new Promise<SnapshotSchemaMetadata>((resolve, reject) => {
            let snapshotSchemaMetadata = <SnapshotSchemaMetadata>{
                schemaName,
                schemaTablesMetadata: [],
            };

            // Return early
            if (tables.length === 0) {
                resolve(snapshotSchemaMetadata);
            }

            let sql, sqlParams;
            if (this.connection.constructor.name === "TrexConnection") {
                const placeholders = tables
                    .map((_, index) => `$${index + 3}`)
                    .join(", ");
                sql = `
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
                `;
                // Use direct_connection_suffix instead of databaseName as snapshot metadata like NOT NULL, PKEY, FKEY is missing in cache.
                // Therefore querying the direct database for this information is required
                sqlParams = [
                    { value: `${databaseName}__srcdb` },
                    { value: schemaName },
                    ...tables.map((table) => ({ value: table })),
                ];
            } else {
                const placeholders = tables
                    .map((_, index) => `$${index + 2}`)
                    .join(", ");
                sql = `SELECT tc.SCHEMA_NAME, tc.TABLE_NAME, tc.COLUMN_NAME, tc.IS_NULLABLE, c.IS_PRIMARY_KEY, rc.COLUMN_NAME AS IS_FOREIGN_KEY FROM SYS.TABLE_COLUMNS AS tc LEFT JOIN SYS."CONSTRAINTS" AS c ON (tc.TABLE_NAME=c.TABLE_NAME AND tc.SCHEMA_NAME=c.SCHEMA_NAME AND tc.COLUMN_NAME=c.COLUMN_NAME) LEFT JOIN SYS."REFERENTIAL_CONSTRAINTS" AS rc ON (tc.TABLE_NAME=rc.TABLE_NAME AND tc.SCHEMA_NAME=rc.SCHEMA_NAME AND tc.COLUMN_NAME=rc.COLUMN_NAME) WHERE tc.SCHEMA_NAME = ? AND tc.TABLE_NAME IN (${placeholders});`;
                sqlParams = [
                    { value: schemaName },
                    ...tables.map((table) => ({ value: table })),
                ];
            }
            this.connection.executeQuery(
                sql,
                sqlParams,
                (err: any, result: MetadataColumnResult[]) => {
                    if (err) {
                        reject(err);
                    } else {
                        logger.info(
                            `Retrieved schema snapshot table metadata for Tables: ${tables} in Schema: ${schemaName}`
                        );
                        const groupedResult = Object.groupBy(
                            result,
                            ({ TABLE_NAME }) => TABLE_NAME
                        );
                        Object.entries(groupedResult).forEach(
                            ([tableName, columnMetadatas]: [
                                string,
                                MetadataColumnResult[]
                            ]) => {
                                const snapshotTableMetadata: SnapshotTableMetadata =
                                    {
                                        tableName,
                                        tableColumnsMetadata:
                                            columnMetadatas.map((e) =>
                                                this.parseSnapshotColumnMetadata(
                                                    e
                                                )
                                            ),
                                    };

                                snapshotSchemaMetadata.schemaTablesMetadata.push(
                                    snapshotTableMetadata
                                );
                            }
                        );
                        resolve(snapshotSchemaMetadata);
                    }
                }
            );
        });
    };

    private parseSnapshotColumnMetadata = (
        elem: MetadataColumnResult
    ): SnapshotColumnMetadata => {
        // Construct column metadata type object
        let columnMetaData = <SnapshotColumnMetadata>{};
        columnMetaData.columnName = elem["COLUMN_NAME"];
        columnMetaData.isNullable =
            elem["IS_NULLABLE"] === "TRUE" ? true : false;
        // If there is a value in primary key, column is a primary key
        columnMetaData.isPrimaryKey =
            elem["IS_PRIMARY_KEY"] === "NoValue" ? false : true;
        // If there is a value in foreign key, column is a foreign key
        columnMetaData.isForeignKey =
            elem["IS_FOREIGN_KEY"] === "NoValue" ? false : true;

        return columnMetaData;
    };
}
