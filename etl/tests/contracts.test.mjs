import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const file = path => fileURLToPath(new URL('../../' + path, import.meta.url))
const read = path => readFileSync(file(path), 'utf8')
const pkg = path => JSON.parse(read(path + '/package.json'))
const flows = existsSync(file('etl/flows/data_transformation')) ? 'etl/flows' : 'plugins/flows'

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
  assert.match(read(root + 'const.ts'), /ANALYSIS_DATA_FLOW = "strategus_plugin"/)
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
