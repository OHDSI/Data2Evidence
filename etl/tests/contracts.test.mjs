import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const file = path => fileURLToPath(new URL('../../' + path, import.meta.url))
const read = path => readFileSync(file(path), 'utf8')
const pkg = path => JSON.parse(read(path + '/package.json'))
const flows = 'etl/flows'

test('deployment inventory and queue are independent of the worker profile', () => {
  const manifest = pkg(flows + '/data_transformation')
  assert.equal(manifest.name, '@data2evidence/data-transformation-flow')
  assert.equal(manifest.trex.flow.workQueue, 'etl')
  assert.deepEqual(manifest.trex.flow.flows.map(f => f.name).sort(), [
    'data_load_fhir_plugin', 'data_load_plugin', 'dataflow_ui_plugin', 'dicom_etl_plugin',
    'fhir_to_omop_plugin', 'mimic_omop_conversion_plugin', 'ner_extract_plugin',
    'questionnaire_plugin', 'waveform_etl_plugin', 'white_rabbit_plugin'
  ])
  assert.match(read('scripts/cli.ts'), /flow_worker_enabled\(options.etl, "D2E_ETL_WORKER"\)/)
  assert.match(read('docker-compose.yml'), /alp-dataflow-gen-worker-etl:\s+(?:<<: .*\s+)?profiles: \[etl\]/)
})
test('notebook submissions and researcher data quality remain available', () => {
  const root = 'plugins/functions/jobplugins/src/'
  assert.match(read(root + 'controllers/PrefectController.ts'), /jupyter-kernel\/flow-run\/strategus/)
  assert.match(read(root + 'controllers/ResearcherController.ts'), /cohort-dqd\/flow-run/)
  assert.match(read('plugins/functions/_shared/flow-runtime/const.ts'), /ANALYSIS_DATA_FLOW = "strategus_plugin"/)
  assert.ok(read('plugins/functions/package.json').includes('/jobplugins/prefect/jupyter-kernel/flow-run/strategus'))
})

test('Analysis Flow no longer registers handlers, scopes or UI', () => {
  const removed = /analysisflow|analysis-ui|prefect\/analysis-run|analysisUi\.researcher/i
  for (const path of ['plugins/functions/package.json', 'plugins/functions/jobplugins/index.ts',
    'plugins/ui/package.json', 'plugins/functions/jobplugins/src/services/PrefectService.ts']) {
    assert.doesNotMatch(read(path), removed)
  }
  assert.equal(existsSync(file('plugins/ui/apps/analysis-ui')), false)
})

test('legacy bookmarks preserve the editor mode, nested route, query and fragment', async () => {
  const { etlTarget } = await import('../../plugins/ui/apps/portal/src/utils/etlTarget.ts')
  for (const [pathname, target] of [
    ['/systemadmin/etl', '/etl/flow?q=value&source=admin#node'],
    ['/systemadmin/etl/123', '/etl/flow/123?q=value&source=admin#node'],
    ['/etl', '/etl/flow?q=value#node'],
    ['/etl/etl', '/etl/flow?q=value#node'],
    ['/etl/etl/edit/123', '/etl/flow/edit/123?q=value#node'],
    ['/etl/flow/123', '/etl/flow/123?q=value#node'],
    ['/etl/concepts', '/etl/concepts?q=value#node']
  ]) {
    assert.equal(etlTarget({ pathname, search: '?q=value', hash: '#node' }), target)
  }
})

test('the ETL plugin owns each moved UI asset and API exactly once', () => {
  const core = pkg('plugins/ui').trex.ui
  const etl = pkg('etl/ui').trex.ui
  for (const source of ['/etl', '/flow', '/mapping', '/resources/concept-mapping']) {
    assert.equal(core.routes.filter(route => route.source === source).length, 0)
    assert.equal(etl.routes.filter(route => route.source === source).length, 1)
  }
  assert.ok(!core.uiplugins.etl && !core.uiplugins.systemadmin.some(item => item.pluginPath === '/flow/lifecycles.js'))
  assert.equal(etl.uiplugins.etl.find(item => item.route === 'flow').pluginPath, '/flow/lifecycles.js')
  const functions = pkg('etl/functions').trex.functions
  const platform = pkg('plugins/functions').trex.functions
  for (const route of functions.api) {
    assert.ok(!platform.api.some(item => item.source === route.source))
    assert.ok(existsSync(file('etl/functions' + route.function + '/index.ts')))
    assert.ok(functions.env[route.env])
  }
  for (const init of functions.init) {
    assert.ok(!platform.init.some(item => item.function === init.function))
  }
  assert.equal(platform.init.filter(item => item.function === '/jobplugins-init').length, 1)
})

test('ETL routes reuse the existing scope rules and role grants', () => {
  const platform = pkg('plugins/functions').trex.functions
  const etl = pkg('etl/functions').trex.functions
  const legacy = platform.scopes.filter(scope => scope.path.startsWith('^/jobplugins/dataflow'))
  assert.ok(legacy.length > 0)
  assert.deepEqual(etl.scopes.filter(scope => scope.path.startsWith('^/etl-api/dataflow')),
    legacy.map(scope => ({ ...scope, path: scope.path.replace('/jobplugins/', '/etl-api/') })))
  assert.deepEqual(Object.keys(etl.roles), [])
  const run = 'dataflowmgmt.prefect.flowRun.add'
  assert.ok(platform.roles.ALP_SYSTEM_ADMIN.includes(run))
  for (const role of ['RESEARCHER', 'ALP_USER_ADMIN', 'ETL_MAPPING_CONTRIBUTOR']) {
    assert.ok(!platform.roles[role].includes(run))
  }
  assert.ok(platform.roles.ETL_MAPPING_CONTRIBUTOR.includes('dataflowmgmt.dataflow.read'))
})
