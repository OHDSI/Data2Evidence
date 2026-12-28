import get from 'lodash/get'
import {
  CdmAttributeType,
  CdmConfig,
  Criteria,
  IFRContentForComplexFilter,
  IFRContentForSimpleFilter,
  IFRDefinition,
  IFRFilterCard,
  IFRFilterCardContent,
  IFRExcludedFilterCard,
  ExtCohortConcept,
  ExtCohortConceptSet,
} from './types'
import { getConceptByCode, getConceptById, getConceptByName, getConceptsFromConceptSet } from './conceptGetters'

export const getExtCohortKeyForEvent = (cdmConfig: CdmConfig, path?: string) => {
  if (!path) {
    return null
  }
  const cohortDefinitionKey = `${path}.cohortDefinitionKey`
  const key: string | null = get(cdmConfig, cohortDefinitionKey) || null
  return key
}

export const getExtCohortInfoForAttribute = (cdmConfig: CdmConfig, path?: string) => {
  if (!path) {
    return null
  }
  const keyPath = `${path}.cohortDefinitionKey`
  const typePath = `${path}.type`
  const type: CdmAttributeType | null = get(cdmConfig, typePath) || null
  const key: string | null = get(cdmConfig, keyPath) || null
  if (!key) {
    return null
  }
  return { key, type }
}

export const convertEventAttributesToConceptSets = async (
  cdmConfig: CdmConfig,
  filterCards: (IFRFilterCard | IFRExcludedFilterCard)[],
  datasetId: string
) => {
  const [, ...nonBasicInfoFilterCards] = filterCards
  const conceptSets: ExtCohortConceptSet[] = []
  for (let i = 0; i < nonBasicInfoFilterCards.length; i += 1) {
    const filterCard = nonBasicInfoFilterCards[i]

    for (let i = 0; i < filterCard.content.length; i += 1) {
      const conceptsForSet: { concept: ExtCohortConcept }[] = []
      const filterContent = filterCard.content[i]
      let conceptSetName: string
      if (filterContent.hasOwnProperty('op') && filterContent['op'] === 'NOT') {
        for (const c of filterContent['content']) {
          const concepts = await extractConceptSets(c, cdmConfig, datasetId)
          concepts.forEach(data => {
            data.concept.STANDARD_CONCEPT_CAPTION = data.concept.STANDARD_CONCEPT === 'S' ? 'Standard' : 'Non-standard'
          })
          conceptsForSet.push(...concepts)
        }
        conceptSetName = filterContent['content'][0].attributes?.content?.[0]?.instanceID
      } else {
        const filter = filterContent as IFRFilterCardContent
        const concepts = await extractConceptSets(filterContent as IFRFilterCardContent, cdmConfig, datasetId)
        concepts.forEach(data => {
          data.concept.STANDARD_CONCEPT_CAPTION = data.concept.STANDARD_CONCEPT === 'S' ? 'Standard' : 'Non-standard'
        })
        conceptsForSet.push(...concepts)
        conceptSetName = filter.attributes?.content?.[0]?.instanceID
      }

      if (conceptsForSet.length) {
        conceptSets.push({
          id: conceptSets.length,
          name: conceptSetName,
          expression: {
            items: conceptsForSet,
          },
        })
      }
    }
  }
  return conceptSets.map(cset => {
    cset.expression.items = cset.expression.items.map(item => {
      return {
        concept: item.concept,
        includeDescendants: !!item.concept.USEDESCENDANTS,
        includeMapped: !!item.concept.USEMAPPED,
      }
    })
    return cset
  })
}

const extractConceptSets = async (filter: IFRFilterCardContent, cdmConfig: CdmConfig, datasetId: string) => {
  const conceptsForSet: {
    concept: ExtCohortConcept
    includeDescendants?: boolean
    includeMapped?: boolean
  }[] = []
  for (
    let attributesContentIndex = 0;
    attributesContentIndex < filter.attributes?.content.length;
    attributesContentIndex += 1
  ) {
    for (
      let constraintContentIndex = 0;
      constraintContentIndex < filter.attributes?.content[attributesContentIndex].constraints?.content.length;
      constraintContentIndex += 1
    ) {
      const constraintContent =
        filter.attributes?.content?.[attributesContentIndex]?.constraints?.content?.[constraintContentIndex]
      const conceptValue = constraintContent && 'value' in constraintContent ? constraintContent.value : undefined

      const cohortDefinitionKey: string | null =
        get(cdmConfig, `${filter.attributes?.content?.[attributesContentIndex].configPath}.cohortDefinitionKey`) || null
      const conceptIdentifierType: 'name' | 'code' | 'id' | null =
        get(cdmConfig, `${filter.attributes?.content?.[attributesContentIndex].configPath}.conceptIdentifierType`) ||
        null
      const type: 'text' | 'time' | 'datetime' | 'conceptSet' | 'num' | null =
        get(cdmConfig, `${filter.attributes?.content?.[attributesContentIndex].configPath}.type`) || null

      if (!conceptValue || cohortDefinitionKey !== 'CodesetId') {
        continue
      }
      if (type === 'conceptSet') {
        const concepts = await getConceptsFromConceptSet({
          conceptSetId: String(conceptValue),
          datasetId,
        })
        concepts.forEach(concept => {
          conceptsForSet.push({
            concept,
            includeDescendants: concept.USEDESCENDANTS,
            includeMapped: concept.USEMAPPED,
          })
        })
      }
      if (!conceptIdentifierType) {
        continue
      }

      const concept = await getConcept(conceptValue, datasetId, conceptIdentifierType)

      if (!concept) {
        continue
      }
      conceptsForSet.push({ concept })
    }
  }
  return conceptsForSet
}

type Params =
  | {
      attrType: 'time'
      content: IFRContentForSimpleFilter[]
    }
  | {
      attrType: Exclude<CdmAttributeType, 'time'>
      content: IFRContentForSimpleFilter
    }
export const convertAttributeContentToCriteria = ({ attrType, content }: Params) => {
  const OPERATORS = {
    '>=': 'gte',
    '>': 'gt',
    '<=': 'lte',
    '<': 'lt',
    '=': 'eq',
  }
  // TODO: implement logic
  switch (attrType) {
    case 'datetime':
      return
    case 'time':
      if (!Array.isArray(content)) {
        return
      }
      if (content.length === 1) {
        const timeContent = content[0]
        if (typeof timeContent.value !== 'string') {
          return null
        }
        return {
          Op: OPERATORS[timeContent.operator],
          // 2023-05-17T00:00:00.000Z to 2023-05-17
          Value: timeContent.value.slice(0, 10),
        }
      } else {
        const timeContent = content[0]
        const timeContent1 = content[1]
        if (typeof timeContent.value !== 'string' || typeof timeContent1.value !== 'string') {
          return null
        }
        return {
          Op: 'bt',
          // 2023-05-17T00:00:00.000Z to 2023-05-17
          Value: timeContent.value.slice(0, 10),
          Extent: timeContent1.value.slice(0, 10),
        }
      }
    case 'text':
      if (Array.isArray(content) || typeof content.value !== 'string') {
        return null
      }
      return
    case 'num':
      if (Array.isArray(content) || typeof content.value !== 'number') {
        return null
      }
      return {
        Op: OPERATORS[content.operator],
        // 2023-05-17T00:00:00.000Z to 2023-05-17
        Value: content.value,
      }
  }
}

// A range such as "40-60" arrives as an AND container of a lower and an upper bound.
const convertNumConstraintToCriteria = (constraint?: IFRContentForSimpleFilter | IFRContentForComplexFilter) => {
  if (!constraint) {
    return null
  }
  if (!('op' in constraint)) {
    return typeof constraint.value === 'number'
      ? convertAttributeContentToCriteria({ attrType: 'num', content: constraint })
      : null
  }
  const bounds = (constraint.content as unknown as IFRContentForSimpleFilter[]).filter(
    expression => typeof expression?.value === 'number'
  )
  if (bounds.length === 1) {
    return convertAttributeContentToCriteria({ attrType: 'num', content: bounds[0] })
  }
  const lower = bounds.find(b => b.operator === '>=' || b.operator === '>')
  const upper = bounds.find(b => b.operator === '<=' || b.operator === '<')
  if (bounds.length !== 2 || !lower || !upper) {
    return null
  }
  // ATLAS "bt" is inclusive on both ends
  const lowerValue = lower.operator === '>' ? (lower.value as number) + 1 : (lower.value as number)
  const upperValue = upper.operator === '<' ? (upper.value as number) - 1 : (upper.value as number)
  return { Op: 'bt', Value: lowerValue, Extent: upperValue }
}

export const createDemographicCriteriaList = async (
  demography: IFRFilterCard | undefined,
  cdmConfig: CdmConfig,
  datasetId: string
): Promise<{ [key: string]: Criteria }[]> => {
  // For bookmarks, we only have a fixed section for basic data
  const content = demography?.content[0].attributes.content
  if (!content?.length) {
    return []
  }
  const demographicCriteriaList: { [key: string]: Criteria } = {}
  for (let i = 0; i < content.length; i += 1) {
    const filterCard = content[i]
    if (!filterCard) {
      continue
    }
    const attributeInfo = getExtCohortInfoForAttribute(cdmConfig, filterCard.configPath)
    if (!(attributeInfo?.key && attributeInfo?.type)) {
      continue
    }

    const conceptIdentifierType: 'name' | 'code' | 'id' | null =
      get(cdmConfig, `${filterCard.configPath}.conceptIdentifierType`) || null
    const constraintContents = filterCard.constraints.content

    if (conceptIdentifierType) {
      const concepts = []
      for (const constraintContent of constraintContents) {
        if (!('operator' in constraintContent)) {
          continue
        }
        const concept = await getConcept(constraintContent.value, datasetId, conceptIdentifierType)
        if (concept) {
          concepts.push({
            CONCEPT_CODE: concept.CONCEPT_CODE,
            CONCEPT_ID: concept.CONCEPT_ID,
            CONCEPT_NAME: concept.CONCEPT_NAME,
            DOMAIN_ID: concept.DOMAIN_ID,
            VOCABULARY_ID: concept.VOCABULARY_ID,
          })
        }
      }
      if (concepts.length) {
        demographicCriteriaList[attributeInfo.key] = concepts
      }
    } else if (attributeInfo.type === 'num') {
      const criteria = convertNumConstraintToCriteria(constraintContents[0])
      if (criteria) {
        demographicCriteriaList[attributeInfo.key] = criteria
      }
    }
  }

  return [demographicCriteriaList]
}

export const getCodesetId = (conceptSets: ExtCohortConceptSet[], instanceId: string) => {
  const conceptSetId = conceptSets.findIndex(conceptSet => {
    return conceptSet?.name?.startsWith(instanceId)
  })
  return conceptSetId
}

export const createCriteriaList = async (
  cdmConfig: CdmConfig,
  ifrDefinition: IFRDefinition,
  conceptSets: ExtCohortConceptSet[],
  datasetId: string
) => {
  const nonBasicFilterCards = ifrDefinition.filter.cards.content
  const criteriaList: any[] = []

  // Each group represents a top level AND relationship
  for (let groupIndex = 0; groupIndex < nonBasicFilterCards.length; groupIndex += 1) {
    const singleOrGroup = nonBasicFilterCards[groupIndex]
    const eventsForFilter: { [key: string]: any[] } = {}
    for (let withinGroupIndex = 0; withinGroupIndex < singleOrGroup.content.length; withinGroupIndex += 1) {
      if (singleOrGroup.content[withinGroupIndex]['op'] === 'NOT') {
        let excludedEventObj: Object = {
          isExcluded: true,
        }
        const excludedCard = singleOrGroup.content[withinGroupIndex] as IFRFilterCard
        for (const c of excludedCard.content) {
          const instanceId = c.instanceID
          const codesetId = getCodesetId(conceptSets, instanceId)
          if (codesetId > -1) {
            excludedEventObj = {
              ...excludedEventObj,
              CodesetId: codesetId,
            }
          }

          const eventKey = getExtCohortKeyForEvent(cdmConfig, c.configPath)
          if (!eventKey) {
            continue
          }

          eventsForFilter[eventKey] = [
            {
              ...excludedEventObj,
            },
          ]
        }
        continue
      }

      let eventObject = {}
      const content = singleOrGroup.content[withinGroupIndex] as IFRFilterCardContent

      const instanceId = content.instanceID
      const codesetId = getCodesetId(conceptSets, instanceId)
      if (codesetId > -1) {
        eventObject = { ...eventObject, CodesetId: codesetId }
      }
      /**
       * ATTRIBUTES
       */
      const attributesForFilter = eventObject
      for (let attrIndex = 0; attrIndex < content.attributes.content.length; attrIndex += 1) {
        const attribute = content.attributes.content[attrIndex]
        const attributeInfo = getExtCohortInfoForAttribute(cdmConfig, attribute.configPath)

        if (attributeInfo?.key && attributeInfo?.type) {
          // Attributes without constraints indicate any value can be used for that attribute.
          // This is equivalent to not making a constraint on such an attribute.
          if (!attribute.constraints.content.length) {
            continue
          }
          for (const constraintContent of attribute.constraints.content) {
            if ('op' in constraintContent) {
              for (let i = 0; i < constraintContent.content.length; i += 1) {
                let criteria: ReturnType<typeof convertAttributeContentToCriteria>
                if (attributeInfo.type === 'time') {
                  criteria = convertAttributeContentToCriteria({
                    attrType: attributeInfo.type,
                    content: constraintContent.content,
                  })
                } else {
                  criteria = convertAttributeContentToCriteria({
                    attrType: attributeInfo.type,
                    content: constraintContent.content[0],
                  })
                }
                if (criteria) {
                  if (attributeInfo.type === 'text') {
                    attributesForFilter[attributeInfo.key] = attributesForFilter[attributeInfo.key] || []
                    attributesForFilter[attributeInfo.key].push(criteria)
                  }
                  attributesForFilter[attributeInfo.key] = {
                    ...criteria,
                  }
                }
              }
            } else {
              // Some filters in cohort definition are directly set in the item's root
              // e.g. Condition Occurrence has Condition set in the root, and that uses CodesetId
              if (attributeInfo.key === 'CodesetId') {
                const conceptSet = conceptSets.find(cset => cset.name === attribute.configPath)
                if (!conceptSet) {
                  continue
                }
                attributesForFilter[attributeInfo.key] = conceptSet.id
              } else {
                const conceptIdentifierType: 'name' | 'code' | 'id' | null =
                  get(cdmConfig, `${attribute.configPath}.conceptIdentifierType`) || null
                const concept = await getConcept(constraintContent.value, datasetId, conceptIdentifierType)
                attributesForFilter[attributeInfo.key] = attributesForFilter[attributeInfo.key] || []
                attributesForFilter[attributeInfo.key].push({
                  CONCEPT_CODE: concept.CONCEPT_CODE,
                  CONCEPT_ID: concept.CONCEPT_ID,
                  CONCEPT_NAME: concept.CONCEPT_NAME,
                  DOMAIN_ID: concept.DOMAIN_ID,
                  VOCABULARY_ID: concept.VOCABULARY_ID,
                })
              }
            }
          }
        }
      }

      /**
       * END ATTRIBUTES
       */
      const eventKey = getExtCohortKeyForEvent(cdmConfig, content.configPath)
      if (!eventKey) {
        continue
      }

      if (eventsForFilter[eventKey]) {
        eventsForFilter[eventKey].push(attributesForFilter)
      } else {
        eventsForFilter[eventKey] = [attributesForFilter]
      }
    }
    criteriaList.push(eventsForFilter)
  }
  return criteriaList
}

export const createInclusionRules = (demographicCriteriaList: { [key: string]: Criteria }[], criteriaList: any[]) => {
  const inclusionRules: any[] = []

  let ruleIndex = 1
  if (demographicCriteriaList.length) {
    inclusionRules.push({
      name: `Inclusion Criteria ${ruleIndex}`,
      expression: {
        Type: 'ALL',
        CriteriaList: [],
        DemographicCriteriaList: demographicCriteriaList,
        Groups: [],
      },
    })
    ruleIndex = ruleIndex + 1
  }

  for (const inclusionCriterias of criteriaList) {
    const criteriaArray: any[] = []
    for (const criteriaName in inclusionCriterias) {
      for (const criteriaInfo of inclusionCriterias[criteriaName]) {
        const { isExcluded, ...criteria } = criteriaInfo
        criteriaArray.push({
          Criteria: {
            [criteriaName]: criteria,
          },
          StartWindow: {
            Start: {
              Coeff: -1,
            },
            End: {
              Coeff: 1,
            },
            UseEventEnd: false,
          },
          Occurrence: getOccurrence(isExcluded),
        })
      }
    }
    inclusionRules.push({
      name: `Inclusion Criteria ${ruleIndex}`,
      expression: {
        Type: 'ANY',
        CriteriaList: criteriaArray,
        DemographicCriteriaList: [],
        Groups: [],
      },
    })
    ruleIndex = ruleIndex + 1
  }
  return inclusionRules
}

const getOccurrence = (isExcluded: boolean) => {
  if (isExcluded) {
    return {
      Type: 0, // for excluded criteria: 0 exact count
      Count: 0,
    }
  }
  return {
    Type: 2, // The criteria container always allows any (Type 2) criteria
    Count: 1,
  }
}
const getConcept = async (
  value: number | string,
  datasetId: string,
  conceptIdentifierType: 'name' | 'code' | 'id' | null
) => {
  if (!conceptIdentifierType) {
    return null
  }
  const concept =
    conceptIdentifierType === 'name'
      ? await getConceptByName({
          conceptName: value as string,
          datasetId,
        })
      : conceptIdentifierType === 'code'
      ? await getConceptByCode({
          conceptCode: value as string,
          datasetId,
        })
      : await getConceptById({
          conceptId: value as unknown as number,
          datasetId,
        })
  return concept
}

