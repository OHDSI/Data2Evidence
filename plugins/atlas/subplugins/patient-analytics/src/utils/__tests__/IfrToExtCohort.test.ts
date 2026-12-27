import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../IfrToExtCohortDeps/api', () => ({
  api: {
    paConfigSvc: { getBackendConfig: vi.fn() },
    terminology: {
      getConceptByName: vi.fn(),
      getConceptById: vi.fn(),
      getConceptByCode: vi.fn(),
      getConceptsFromConceptSet: vi.fn(),
    },
    d2eWebapi: { getIncludedConcepts: vi.fn() },
  },
}))

import { api } from '../IfrToExtCohortDeps/api'
import { convertIFRToExtCohort } from '../IfrToExtCohort'
import BooleanContainers from '../../lib/ifr/BooleanContainers'
import InternalFilterRepresentation from '../../lib/ifr/InternalFilterRepresentation'

const { Expression, Attribute, FilterCard, Filter, ConfigMetadata } = InternalFilterRepresentation as any

const cdmConfig = {
  patient: {
    attributes: {
      Gender: { type: 'text', cohortDefinitionKey: 'Gender', conceptIdentifierType: 'name' },
      Age: { type: 'num', cohortDefinitionKey: 'Age', conceptIdentifierType: '' },
    },
    interactions: {
      conditionoccurrence: {
        cohortDefinitionKey: 'ConditionOccurrence',
        attributes: {
          conditionconceptset: { type: 'conceptSet', cohortDefinitionKey: 'CodesetId', conceptIdentifierType: '' },
        },
      },
    },
  },
}

const female = {
  concept_id: 8532,
  concept_name: 'FEMALE',
  concept_code: 'F',
  domain_id: 'Gender',
  vocabulary_id: 'Gender',
}

const attribute = (configPath: string, content: unknown[]) =>
  new Attribute({ configPath, instanceID: configPath, constraints: new BooleanContainers.Or(content) })

const card = (configPath: string, instanceID: string, attributes: unknown[]) =>
  new FilterCard({
    configPath,
    instanceNumber: 0,
    instanceID,
    name: configPath,
    attributes: new BooleanContainers.And(attributes),
    inactive: false,
  })

const buildIfr = (patientAttributes: unknown[], otherCards: unknown[] = []) => ({
  filter: new Filter({
    configMetadata: new ConfigMetadata('A', 'config-id'),
    cards: new BooleanContainers.And([
      new BooleanContainers.Or([card('patient', 'patient', patientAttributes)]),
      ...otherCards.map(c => new BooleanContainers.Or([c])),
    ]),
  }),
})

const demographics = (result: any) =>
  result.InclusionRules.find((rule: any) => rule.expression.Type === 'ALL')?.expression.DemographicCriteriaList

describe('utils/IfrToExtCohort', () => {
  beforeEach(() => {
    vi.mocked(api.paConfigSvc.getBackendConfig).mockResolvedValue({ config: cdmConfig, meta: {} })
    vi.mocked(api.terminology.getConceptByName).mockImplementation(async (name: string) =>
      name === 'FEMALE' ? [female] : []
    )
    vi.mocked(api.d2eWebapi.getIncludedConcepts).mockResolvedValue([
      { CONCEPT_ID: 317576, CONCEPT_NAME: 'Coronary arteriosclerosis', STANDARD_CONCEPT: 'S', USEDESCENDANTS: true },
    ])
  })

  it('keeps the gender constraint', async () => {
    const ifr = buildIfr([attribute('patient.attributes.Gender', [new Expression({ operator: '=', value: 'FEMALE' })])])
    const result = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(demographics(result)).toEqual([
      {
        Gender: [
          { CONCEPT_CODE: 'F', CONCEPT_ID: 8532, CONCEPT_NAME: 'FEMALE', DOMAIN_ID: 'Gender', VOCABULARY_ID: 'Gender' },
        ],
      },
    ])
  })

  it('keeps an age range nested in an AND container', async () => {
    const ifr = buildIfr([
      attribute('patient.attributes.Age', [
        new BooleanContainers.And([
          new Expression({ operator: '>=', value: 40 }),
          new Expression({ operator: '<=', value: 60 }),
        ]),
      ]),
    ])
    const result = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(demographics(result)).toEqual([{ Age: { Op: 'bt', Value: 40, Extent: 60 } }])
  })

  it('keeps a single age bound', async () => {
    const ifr = buildIfr([attribute('patient.attributes.Age', [new Expression({ operator: '>', value: 50 })])])
    const result = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(demographics(result)).toEqual([{ Age: { Op: 'gt', Value: 50 } }])
  })

  it('converts exclusive range bounds to an inclusive between', async () => {
    const ifr = buildIfr([
      attribute('patient.attributes.Age', [
        new BooleanContainers.And([
          new Expression({ operator: '>', value: 39 }),
          new Expression({ operator: '<', value: 61 }),
        ]),
      ]),
    ])
    const result = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(demographics(result)).toEqual([{ Age: { Op: 'bt', Value: 40, Extent: 60 } }])
  })

  it('keeps every selected gender', async () => {
    vi.mocked(api.terminology.getConceptByName).mockImplementation(async (name: string) => [
      { ...female, concept_name: name },
    ])
    const ifr = buildIfr([
      attribute('patient.attributes.Gender', [
        new Expression({ operator: '=', value: 'FEMALE' }),
        new Expression({ operator: '=', value: 'MALE' }),
      ]),
    ])
    const result = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(demographics(result)[0].Gender.map((c: any) => c.CONCEPT_NAME)).toEqual(['FEMALE', 'MALE'])
  })

  it('does not mutate the IFR, so converting it again gives the same result', async () => {
    const ifr = buildIfr(
      [attribute('patient.attributes.Gender', [new Expression({ operator: '=', value: 'FEMALE' })])],
      [
        card('patient.interactions.conditionoccurrence', 'patient.interactions.conditionoccurrence.1', [
          attribute('patient.interactions.conditionoccurrence.attributes.conditionconceptset', [
            new Expression({ operator: '=', value: 'webapi:42' }),
          ]),
        ]),
      ]
    )
    const first = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(ifr.filter.cards.content).toHaveLength(2)
    const second = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(second).toEqual(first)
  })

  it('keeps gender and a condition constrained by a concept set', async () => {
    const ifr = buildIfr(
      [attribute('patient.attributes.Gender', [new Expression({ operator: '=', value: 'FEMALE' })])],
      [
        card('patient.interactions.conditionoccurrence', 'patient.interactions.conditionoccurrence.1', [
          attribute('patient.interactions.conditionoccurrence.attributes.conditionconceptset', [
            new Expression({ operator: '=', value: 'webapi:42' }),
          ]),
        ]),
      ]
    )
    const result = await convertIFRToExtCohort(ifr as any, 'dataset', 'config-id')
    expect(demographics(result)?.[0].Gender?.[0].CONCEPT_ID).toBe(8532)
    expect(result.ConceptSets).toHaveLength(1)
    expect(result.ConceptSets[0].expression.items[0].concept.CONCEPT_ID).toBe(317576)
    const conditionRule = result.InclusionRules.find((rule: any) => rule.expression.Type === 'ANY')
    expect(conditionRule.expression.CriteriaList).toHaveLength(1)
    expect(conditionRule.expression.CriteriaList[0].Criteria).toEqual({ ConditionOccurrence: { CodesetId: 0 } })
  })
})
