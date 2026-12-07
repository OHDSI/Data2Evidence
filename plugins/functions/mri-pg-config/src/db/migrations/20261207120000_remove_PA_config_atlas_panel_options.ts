import { Knex } from "knex";
import { env } from "../../env";

// The Patient Analytics settings `usePaAtlas` and `atlasCohortDefinition` no
// longer exist (#3657). `panelOptions` is a strict object in the config
// definition, so a stored config that still has either key fails validation
// when an admin saves or activates it. Remove both keys from every stored PA
// config.
//
// The JSON is parsed and written in code, not through a `::jsonb` round trip,
// because jsonb reorders object keys, and the key order sets the order of the
// attributes and filter cards in the UI.
const PA_CONFIG_TYPE = "HC/MRI/PA";
const REMOVED_PANEL_OPTIONS = ["usePaAtlas", "atlasCohortDefinition"];

const table = `${env.PG_SCHEMA}."ConfigDbModels_Config"`;

// Returns the config JSON without the removed options, or null when the config
// does not have any of them (so it is left untouched).
export function removePanelOptions(data: string): string | null {
  const config = JSON.parse(data);
  const panelOptions = config?.panelOptions;
  if (!panelOptions || typeof panelOptions !== "object") {
    return null;
  }
  let changed = false;
  for (const option of REMOVED_PANEL_OPTIONS) {
    if (option in panelOptions) {
      delete panelOptions[option];
      changed = true;
    }
  }
  return changed ? JSON.stringify(config) : null;
}

export async function up(knex: Knex): Promise<void> {
  const likes = REMOVED_PANEL_OPTIONS.map(() => `strpos("Data", ?) > 0`).join(" OR ");
  const { rows } = await knex.raw(
    `SELECT "Id", "Version", "Data" FROM ${table} WHERE "Type" = ? AND (${likes})`,
    [PA_CONFIG_TYPE, ...REMOVED_PANEL_OPTIONS],
  );
  for (const row of rows) {
    const updated = removePanelOptions(row.Data);
    if (updated !== null) {
      await knex.raw(`UPDATE ${table} SET "Data" = ? WHERE "Id" = ? AND "Version" = ?`, [
        updated,
        row.Id,
        row.Version,
      ]);
    }
  }
}

// The removed settings are not coming back, and their values are not kept.
export async function down(): Promise<void> {}
