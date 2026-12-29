import assert from 'node:assert/strict'
import { PGlite } from 'npm:@electric-sql/pglite@0.6.4'

const read = path => Deno.readTextFileSync(new URL(path, import.meta.url))
const migrations = '../../plugins/functions/jobplugins-init/src/db/migrations/'
function sql(name) {
  const source = read(migrations + name + '.ts')
  return source.match(/const rawUp = `([\s\S]*?)`/)[1].replaceAll('${env.PG_SCHEMA}', 'jobplugins')
}

Deno.test('fresh and upgraded stores keep all graph types, mappings and run references', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE SCHEMA jobplugins; SET search_path TO jobplugins; CREATE TABLE knex_migrations (id int, name text, batch int)')
    await db.exec(sql('20250409151412_create_ui_flow_tables'))
    await db.exec(sql('20260805120000_create_concept_mapping_suggestion_tables'))
    const upgrade = sql('20260902120000_complete_mapping_suggestion_columns')
    await db.exec('BEGIN;' + upgrade + 'SELECT score, suggested_by_name, approved_by_name FROM concept_mapping_suggestion; ROLLBACK;')
    await db.exec(`
      ALTER TABLE concept_mapping_suggestion ADD COLUMN score double precision;
      INSERT INTO "Canvas" (id, type, name, created_by, modified_by, last_flow_run_id)
        SELECT gen_random_uuid(), t, t, 'user', 'user', gen_random_uuid()
        FROM unnest(ARRAY['datatransformation-flow','analysis-flow']) AS t;
      INSERT INTO "Graph" (id,canvas_id,version,flow,created_by,modified_by)
        SELECT gen_random_uuid(),id,v,'{"nodes":[{"file":"node/input.csv"}],"edges":[]}','user','user'
        FROM "Canvas" CROSS JOIN generate_series(1,2) AS v;
      INSERT INTO concept_mapping_suggestion
        (id,created_by,modified_by,dataflow_id,node_id,source_row_id,target_concept_id,suggested_by,score)
        SELECT gen_random_uuid(),'user','user',id::text,'node','1',1,'user',0.75 FROM "Canvas" WHERE type='datatransformation-flow';
      INSERT INTO concept_mapping_row_flag VALUES ('user',now(),'user',now(),'flow','node','1',true);
      CREATE SCHEMA trex;
      CREATE TABLE trex."Canvas" AS TABLE "Canvas";
      CREATE TABLE trex."Graph" AS TABLE "Graph";
    `)
    const snapshot = async () => (await db.query(`SELECT c.*,g.id AS revision,g.flow,g.version FROM "Canvas" c
      JOIN "Graph" g ON g.canvas_id=c.id ORDER BY c.id,g.version`)).rows
    const before = await snapshot()
    const preflight = read('../scripts/preflight.sql')
    await db.exec(preflight)
    await db.exec(upgrade)
    await db.exec(upgrade)
    await db.exec(preflight)
    assert.deepEqual(await snapshot(), before)
    assert.deepEqual((await db.query('SELECT score,suggested_by_name,approved_by_name FROM concept_mapping_suggestion')).rows,
      [{ score: 0.75, suggested_by_name: null, approved_by_name: null }])
    assert.equal((await db.query('SELECT flagged FROM concept_mapping_row_flag')).rows[0].flagged, true)
    await db.exec(`DELETE FROM "Canvas" WHERE type='datatransformation-flow'`)
    assert.deepEqual(await snapshot(), before.filter(row => row.type === 'analysis-flow'))
  } finally {
    await db.close()
  }
})
