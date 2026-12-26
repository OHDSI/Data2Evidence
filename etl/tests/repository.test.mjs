import assert from 'node:assert/strict'
import { PGlite } from 'npm:@electric-sql/pglite@0.6.4'
import { PGLiteSocketServer } from 'npm:@electric-sql/pglite-socket@0.3.5'
import '../functions/etl/tests/_setup.ts'

Deno.test('the ETL repository cannot read, run or mutate an unrelated canvas', async () => {
  const db = await PGlite.create()
  const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 15438 })
  await server.start()
  Deno.env.set('PG__HOST', '127.0.0.1')
  Deno.env.set('PG__PORT', '15438')
  Deno.env.set('PG__DB_NAME', 'postgres')
  Deno.env.set('PG_ADMIN_USER', 'postgres')
  Deno.env.set('NODE_ENV', 'production')
  const { default: source } = await import('../functions/etl/src/db/datasource.ts')
  try {
    await db.exec('CREATE SCHEMA jobplugins')
    for (const name of ['20250409151412_create_ui_flow_tables', '20260805120000_create_concept_mapping_suggestion_tables', '20260902120000_complete_mapping_suggestion_columns']) {
      const path = new URL('../../plugins/functions/jobplugins-init/src/db/migrations/' + name + '.ts', import.meta.url)
      await db.exec(Deno.readTextFileSync(path).match(/const rawUp = `([\s\S]*?)`/)[1].replaceAll('${env.PG_SCHEMA}', 'jobplugins'))
    }
    const id = crypto.randomUUID()
    const revision = crypto.randomUUID()
    await db.exec(`
      INSERT INTO jobplugins."Canvas" (id,type,name,created_by,modified_by) VALUES ('${id}','analysis-flow','legacy','user','user');
      INSERT INTO jobplugins."Graph" (id,canvas_id,version,flow,created_by,modified_by)
      VALUES ('${revision}','${id}',1,'{"nodes":[],"edges":[]}', 'user','user');`)
    await source.initialize()
    for (const entity of source.entityMetadatas) {
      await source.getRepository(entity.target).createQueryBuilder('record').limit(0).getMany()
    }
    const { TransformationService } = await import('../functions/etl/src/services/DataTransformationService.ts')
    const { EtlRunService } = await import('../functions/etl/src/services/EtlRunService.ts')
    const service = new TransformationService()
    service.getMainGit = async () => null
    const token = 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1c2VyIn0.'
    const dto = { name: 'flow', dataflow: { nodes: [], edges: [] } }
    assert.equal(await service.getCanvas(id), null)
    assert.deepEqual(await service.getCanvasList(), [])
    await assert.rejects(new EtlRunService().createFlowrun(id, token), /ETL revision not found/)
    await assert.rejects(service.createCanvas({ ...dto, id }, token), /ETL revision not found/)
    await assert.rejects(service.deleteCanvas(id, token), /ETL flow not found/)
    await assert.rejects(service.deleteGraph(id, revision, token), /do not match/)
    const saved = await service.createCanvas(dto, token)
    const updated = await service.createCanvas({ ...dto, id: saved.id }, token)
    assert.equal(updated.version, 2)
    const copy = await service.duplicateCanvas(saved.id, saved.revisionId, { name: 'copy' }, token)
    assert.equal((await service.getCanvasList()).length, 2)
    await service.deleteCanvas(copy.id, token)
    service.getMainGit = async () => ({
      ensureLatest() {}, listFiles: () => [id + '.json'], readFile: () => JSON.stringify(dto.dataflow),
    })
    await assert.rejects(service.overwriteAllCanvasesFromRemote(token), /duplicate key/)
    assert.equal((await service.getCanvas(saved.id)).revisions.length, 2)
    const historical = await source.query('SELECT id FROM jobplugins."Graph" WHERE canvas_id=$1', [id])
    assert.deepEqual(historical, [{ id: revision }])
  } finally {
    if (source.isInitialized) await source.destroy()
    await server.stop()
    await db.close()
  }
})
