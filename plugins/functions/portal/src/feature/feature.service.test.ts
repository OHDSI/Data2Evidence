import { afterEach, beforeEach, describe, it } from '@std/testing/bdd'
import { assertEquals } from '@std/assert'
import { FeatureService } from './feature.service.ts'

const BASE_PLUGIN_JSON = {
  researcher: [
    { name: 'Concepts', featureFlag: 'conceptSets', visible: true, defaultEnabled: true }
  ],
  systemadmin: []
}

const WIZARDS_ENTRY = { name: 'Wizards', featureFlag: 'wizards', visible: true, defaultEnabled: true }

function buildService(savedRows: { feature: string; isEnabled: boolean }[]) {
  const transactionRunner = {} as never
  const featureRepo = { getFeatures: async () => savedRows } as never
  const requestContextService = {
    getAuthToken: () => ({ sub: 'u1' }),
    getOriginalToken: () => 'Bearer t'
  } as never
  return new FeatureService(transactionRunner, featureRepo, requestContextService)
}

function stubPluginJson(pluginJson: unknown) {
  globalThis.fetch = (() =>
    Promise.resolve({
      ok: true,
      json: async () => JSON.stringify(pluginJson)
    })) as unknown as typeof fetch
}

describe('FeatureService wizards flag', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    stubPluginJson(BASE_PLUGIN_JSON)
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('lists wizards as disabled when no row is saved', async () => {
    const features = await buildService([]).getFeatures()
    const found = features.filter(f => f.feature === 'wizards')
    assertEquals(found, [
      { feature: 'wizards', name: 'Wizards', nameI18nKey: 'FEATURE__WIZARDS', isEnabled: false }
    ])
  })

  it('lists wizards once with the saved value', async () => {
    const features = await buildService([{ feature: 'wizards', isEnabled: true }]).getFeatures()
    const found = features.filter(f => f.feature === 'wizards')
    assertEquals(found.length, 1)
    assertEquals(found[0].isEnabled, true)
  })

  it('lists wizards once when the plugin json also has a wizards entry', async () => {
    stubPluginJson({ ...BASE_PLUGIN_JSON, researcher: [...BASE_PLUGIN_JSON.researcher, WIZARDS_ENTRY] })
    const features = await buildService([]).getFeatures()
    assertEquals(features.filter(f => f.feature === 'wizards').length, 1)
  })
})
