import type { Knex } from "knex";

const env = Deno.env.toObject();
// Older sites can already have some or all of these from TypeORM synchronize.
const rawUp = `ALTER TABLE ${env.PG_SCHEMA}.concept_mapping_suggestion
  ADD COLUMN IF NOT EXISTS score double precision,
  ADD COLUMN IF NOT EXISTS suggested_by_name varchar,
  ADD COLUMN IF NOT EXISTS approved_by_name varchar;`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(rawUp);
}

export async function down(): Promise<void> {
  // Keep existing approvals and scores when rolling back to the old editor.
}
