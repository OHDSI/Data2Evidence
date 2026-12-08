from typing import Optional

from psycopg2 import sql as pg_sql

from _shared_flow_utils.dao.daobase import DaoBase
from _shared_flow_utils.dao.trexdao import TrexDao
from _shared_flow_utils.types import DBCredentialsType, SupportedDatabaseDialects, UserType


class DatabricksDao(TrexDao):
    """
    A Databricks source, read through Trex (#3142, Postgres pattern).

    Flows never connect to Databricks themselves. Trex attaches the Unity Catalog
    catalog as ``<databaseCode>__srcdb`` (community ``databricks`` DuckDB extension),
    and this DAO asks Trex over pgwire:

    - catalog metadata (schemas, tables, columns) from DuckDB's ``information_schema``
      for that catalog;
    - statements that must run inside Databricks (row counts, quantiles) through
      ``databricks_query('<databaseCode>__srcdb', '<Databricks SQL>')``.

    Databricks has no indexes or enforced primary keys, so the index getters
    return nothing.
    """

    def __init__(
        self,
        database_code: str,
        user_type: UserType = UserType.ADMIN_USER,
        cache_id: Optional[str] = None,
    ):
        super().__init__(database_code, user_type, cache_id=cache_id)

    @property
    def dialect(self):
        return SupportedDatabaseDialects.DATABRICKS.value

    @property
    def tenant_configs(self) -> DBCredentialsType:
        # The pgwire connection is Trex's, but callers branch on the source
        # dialect (tenant_configs.dialect), so report databricks.
        return super().tenant_configs.model_copy(
            update={"dialect": SupportedDatabaseDialects.DATABRICKS.value}
        )

    @property
    def source_alias(self) -> str:
        """The DuckDB catalog Trex attaches the Databricks catalog as."""
        return f"{self.database_code}__srcdb"

    @property
    def source_catalog(self) -> str:
        """The Unity Catalog catalog name (the credential's databaseName)."""
        return DaoBase.tenant_configs.fget(self).databaseName

    # --- Databricks pass-through ---
    def query_source(self, statement: str) -> list:
        """Run Databricks SQL inside the SQL warehouse and return its rows."""
        sql = pg_sql.SQL("SELECT * FROM databricks_query({alias}, {statement})").format(
            alias=pg_sql.Literal(self.source_alias),
            statement=pg_sql.Literal(statement),
        )
        return self.execute_sql(sql, fetch=True)

    def clear_pg_cache(self) -> None:
        # Drop the extension's cached remote catalog so new tables are seen.
        self.execute_sql("CALL databricks_clear_cache();")

    # --- Metadata from the attached catalog ---
    def get_schema_names(self) -> list[str]:
        sql = pg_sql.SQL(
            "SELECT schema_name FROM information_schema.schemata "
            "WHERE catalog_name = {catalog} ORDER BY schema_name"
        ).format(catalog=pg_sql.Literal(self.source_alias))
        return [row[0] for row in self.execute_sql(sql, fetch=True)]

    def check_schema_exists(self, schema: str) -> bool:
        return schema in self.get_schema_names()

    def get_table_names(self, schema: str, include_views=False) -> list[str]:
        # The extension lists views as BASE TABLE too; both copy the same way.
        sql = pg_sql.SQL(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_catalog = {catalog} AND table_schema = {schema} "
            "ORDER BY table_name"
        ).format(
            catalog=pg_sql.Literal(self.source_alias),
            schema=pg_sql.Literal(schema),
        )
        return [row[0] for row in self.execute_sql(sql, fetch=True)]

    def get_columns(self, schema: str, table: str) -> list[str]:
        return super().get_columns(f"{self.source_alias}.{schema}", table)

    def get_column_types(self, schema: str, table: str) -> list[tuple[str, str, bool]]:
        """(column_name, DuckDB data_type, nullable) in ordinal order."""
        sql = pg_sql.SQL(
            "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
            "WHERE table_catalog = {catalog} AND table_schema = {schema} AND table_name = {table} "
            "ORDER BY ordinal_position"
        ).format(
            catalog=pg_sql.Literal(self.source_alias),
            schema=pg_sql.Literal(schema),
            table=pg_sql.Literal(table),
        )
        return [
            (name, data_type, str(nullable).upper() == "YES")
            for name, data_type, nullable in self.execute_sql(sql, fetch=True)
        ]

    def get_indexes_for_table(self, schema: str, table: str) -> list[dict]:
        return []

    def get_indexes_for_pk(self, schema: str, table: str) -> dict:
        return {}
