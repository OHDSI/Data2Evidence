/**
 * Sets a user's default configuration for a config type, replacing any
 * existing row. The four `%s` are user, config type, id and version.
 * Every dialect other than "hana" runs on PostgreSQL or DuckDB, which share
 * the ON CONFLICT form.
 */
export function upsertUserDefaultConfigQuery(
  dialect: string | undefined
): string {
  if (dialect === "hana") {
    return (
      'UPSERT "ConfigDbModels_UserDefaultConfig" ' +
      '("User", "ConfigType", "ConfigId", "ConfigVersion") VALUES (%s,%s,%s,%s) WITH PRIMARY KEY'
    );
  }
  // EXCLUDED rather than `$n`, so both HANA translators pass the statement through.
  return `INSERT INTO "ConfigDbModels_UserDefaultConfig" ("User", "ConfigType", "ConfigId", "ConfigVersion")
          VALUES (%s,%s,%s,%s) ON CONFLICT ("User", "ConfigType")
          DO UPDATE SET "ConfigId" = EXCLUDED."ConfigId", "ConfigVersion" = EXCLUDED."ConfigVersion"`;
}
