import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const script = readFileSync(new URL('./no-cdm-sources.js', import.meta.url), 'utf8')
const source = (sourceKey, cdm, vocabulary, results) => ({
  sourceKey,
  daimons: [['CDM', cdm], ['Vocabulary', vocabulary], ['Results', results]].map(([daimonType, tableQualifier]) => ({
    daimonType, tableQualifier,
  })),
})

async function load(url, body, init) {
  const window = { fetch: async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), init) }
  vm.runInNewContext(script, { window, Headers, Response })
  return window.fetch(url)
}
const types = (s) => s.daimons.map((d) => d.daimonType)

test('leaves only Results on a No CDM source, and other sources alone', async () => {
  const list = [
    source('no-cdm', '_a.dc_results', '_v.cdm', '_a.dc_results'),
    source('cache', '_b.cdm', '_b.cdm', '_b.results'),
    source('one-schema', 'cdm', 'cdm', 'cdm'),
    { sourceKey: 'bare' },
  ]
  for (const url of ['/WebAPI/source/sources', 'https://h/WebAPI/source/sources?x=1', { url: '/d2e-webapi/source/sources' }]) {
    const out = await (await load(url, list)).json()
    assert.deepEqual(types(out[0]), ['Results'])
    assert.deepEqual(out.slice(1), list.slice(1))
  }
})

test('does not touch other requests, errors or unexpected answers', async () => {
  const list = [source('no-cdm', '_a.dc_results', '_v.cdm', '_a.dc_results')]
  assert.deepEqual(await (await load('/WebAPI/source/details/3', list)).json(), list)
  const denied = await load('/WebAPI/source/sources', list, { status: 403 })
  assert.deepEqual([denied.status, await denied.json()], [403, list])
  assert.equal(await (await load('/WebAPI/source/sources', '<html>')).text(), '<html>')
})
