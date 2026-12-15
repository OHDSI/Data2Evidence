/**
 * Catalog (metadata) lookups, one implementation per database.
 *
 * These read the database catalog rather than domain data, so each dialect
 * writes its own SQL here instead of relying on the HANA-to-DuckDB translator
 * to pattern-match a HANA statement. Every dialect other than "hana" runs on
 * the Trex (DuckDB) engine. That SQL still passes through the HANA translator
 * (legacy or sqlrender-rs), so it is written in a form both pass through:
 * `?` parameters, CAST instead of `::`, no functions HANA does not have.
 */

export interface CatalogParameter {
  value: string;
}

export interface CatalogQuery {
  sql: string;
  parameters: CatalogParameter[];
}

const isHana = (dialect: string | undefined): boolean => dialect === "hana";

const params = (...values: string[]): CatalogParameter[] =>
  values.map((value) => ({ value }));

/**
 * Column names of a table or view. `database` is the attached catalog name and
 * is ignored on HANA, which has a single catalog.
 */
export function columnNamesQuery(
  dialect: string | undefined,
  database: string,
  schema: string,
  relation: string
): CatalogQuery {
  if (isHana(dialect)) {
    return {
      sql: `SELECT COLUMN_NAME
        FROM TABLE_COLUMNS
        WHERE SCHEMA_NAME = ?
        AND TABLE_NAME = ?
        UNION
        SELECT COLUMN_NAME
        FROM VIEW_COLUMNS
        WHERE SCHEMA_NAME = ?
        AND VIEW_NAME = ?
        ORDER BY "COLUMN_NAME"`,
      parameters: params(schema, relation, schema, relation),
    };
  }
  return {
    sql: `SELECT COLUMN_NAME AS "COLUMN_NAME"
        from information_schema.columns
        where table_catalog = CAST(? AS VARCHAR) AND table_schema = CAST(? AS VARCHAR) AND TABLE_NAME = CAST(? AS VARCHAR)
        UNION
        SELECT column_name as "COLUMN_NAME"
        from duckdb_columns()
        WHERE database_name = CAST(? AS VARCHAR) and schema_name = CAST(? AS VARCHAR) and table_name = CAST(? AS VARCHAR)
        ORDER BY "column_name"`,
    parameters: params(database, schema, relation, database, schema, relation),
  };
}

/**
 * Same lookup as {@link columnNamesQuery} with the column aliased `value`, for
 * the column suggestion endpoint. Placeholders are `%s` because the caller
 * binds them through QueryObject.format.
 */
export function columnValuesQuery(
  dialect: string | undefined,
  database: string,
  schema: string,
  relation: string
): CatalogQuery {
  if (isHana(dialect)) {
    return {
      sql: `SELECT COLUMN_NAME as "value"
      FROM  VIEW_COLUMNS WHERE SCHEMA_NAME = %s AND VIEW_NAME = %s
      UNION
      SELECT COLUMN_NAME as "value"
      FROM  TABLE_COLUMNS WHERE SCHEMA_NAME = %s AND TABLE_NAME = %s`,
      parameters: params(schema, relation, schema, relation),
    };
  }
  return {
    sql: `SELECT column_name as "value"
      from information_schema.columns
      where table_catalog = %s AND table_schema = %s AND TABLE_NAME = %s
      UNION
      SELECT column_name as "value"
      from duckdb_columns()
      WHERE database_name = %s and schema_name = %s and table_name = %s
      ORDER BY "column_name"`,
    parameters: params(database, schema, relation, database, schema, relation),
  };
}

export interface TableCountQuery extends CatalogQuery {
  /** Key of the count in each result row; HANA upper-cases it, DuckDB does not. */
  countColumn: string;
}

/**
 * Counts the tables and views named `relation` in `schema`. The caller sums
 * the rows, so a result above zero means the relation exists.
 */
export function relationCountQuery(
  dialect: string | undefined,
  database: string,
  schema: string,
  relation: string
): TableCountQuery {
  if (isHana(dialect)) {
    return {
      sql: `SELECT COUNT(*) AS tableCount from tables where schema_name=? and table_name=?
    UNION SELECT COUNT(*) AS tableCount from views where schema_name=? and view_name=?`,
      parameters: params(schema, relation, schema, relation),
      countColumn: "TABLECOUNT",
    };
  }
  return {
    sql: `select count(*) AS tableCount from information_schema.tables where table_catalog=? and table_schema=? and table_name=?
    UNION select count(*) AS tableCount from duckdb_views where database_name=? and schema_name=? and view_name=?`,
    parameters: params(database, schema, relation, database, schema, relation),
    countColumn: "tableCount",
  };
}

/**
 * Sub-select returning the data type of one column of the code table, used as
 * a derived table in the config suggestion query. Names are interpolated, as
 * they were in the HANA statement this replaces.
 */
export function columnDataTypeSubquery(
  dialect: string | undefined,
  relation: string,
  column: string
): string {
  if (isHana(dialect)) {
    return `Select DATA_TYPE_NAME as dataType from VIEW_COLUMNS WHERE VIEW_NAME
         = '${relation}' AND COLUMN_NAME = '${column}'
         UNION Select DATA_TYPE_NAME as dataType from TABLE_COLUMNS WHERE TABLE_NAME
         = '${relation}' AND COLUMN_NAME
         = '${column}'`;
  }
  // information_schema rather than pg_attribute and format_type(), which the
  // HANA translator does not read. The table_schema branch filters by the
  // relation name, as the translated statement always did.
  return `Select data_type as "dataType" from information_schema.columns where table_name = '${relation}' and column_name = '${column}'
         UNION Select data_type as "dataType" from information_schema.columns where table_schema='${relation}' and column_name = '${column}'`;
}

/** One SELECT listing the columns and types of the patient view. */
export function patientViewColumnsSelect(
  dialect: string | undefined,
  view: string
): string {
  if (isHana(dialect)) {
    return `SELECT DISTINCT COLUMN_NAME AS BASIC_TYPE, 'PATIENT' AS origin, DATA_TYPE_NAME as DATATYPE FROM VIEW_COLUMNS
        WHERE VIEW_NAME='${view}'`;
  }
  return `select distinct column_name as "BASIC_TYPE", 'PATIENT' AS origin, data_type as "DATATYPE" FROM information_schema.columns where table_name = '${view}'`;
}
