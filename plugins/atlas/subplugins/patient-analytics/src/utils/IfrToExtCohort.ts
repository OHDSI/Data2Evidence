import { CdmConfig, IFRDefinition, IFRFilterCard, ExtCohortDefinition } from './IfrToExtCohortDeps/types'
import {
  convertEventAttributesToConceptSets,
  createCriteriaList,
  createDemographicCriteriaList,
  createInclusionRules,
} from './IfrToExtCohortDeps/cdmConfigUtils'
import { api } from './IfrToExtCohortDeps/api'

export const convertIFRToExtCohort = async (
  ifrDefinition: IFRDefinition,
  datasetId: string,
  configId: string
): Promise<ExtCohortDefinition> => {
  const backendConfig = await api.paConfigSvc.getBackendConfig(datasetId, configId)
  const cdmConfig: CdmConfig = backendConfig.config
  const conceptSets = await convertEventAttributesToConceptSets(
    cdmConfig,
    ifrDefinition.filter.cards.content,
    datasetId
  )
  // The caller's IFR is the store's cached getter value, so it must not be mutated.
  const [demography, ...nonBasicCards] = ifrDefinition.filter.cards.content
  const nonBasicIfr = {
    ...ifrDefinition,
    filter: { ...ifrDefinition.filter, cards: { ...ifrDefinition.filter.cards, content: nonBasicCards } },
  }
  const demographicCriteriaList = await createDemographicCriteriaList(
    demography as IFRFilterCard | undefined,
    cdmConfig,
    datasetId
  )
  const criteriaList = await createCriteriaList(cdmConfig, nonBasicIfr, conceptSets, datasetId)
  return {
    ConceptSets: conceptSets,
    PrimaryCriteria: {
      CriteriaList: [
        // Entry event to capture all patients
        // This cannot be empty for ATLAS
        {
          ObservationPeriod: {
            PeriodStartDate: {
              Value: '1800-01-01',
              Op: 'gt',
            },
            PeriodEndDate: {
              Value: '2999-01-01',
              Op: 'lt',
            },
          },
        },
      ],
      ObservationWindow: {
        PriorDays: 0,
        PostDays: 0,
      },
      PrimaryCriteriaLimit: {
        Type: 'First',
      },
    },
    QualifiedLimit: {
      Type: 'First',
    },
    ExpressionLimit: {
      Type: 'First',
    },
    InclusionRules: createInclusionRules(demographicCriteriaList, criteriaList),
    CensoringCriteria: [],
    CollapseSettings: {
      CollapseType: 'ERA',
      EraPad: 0,
    },
    CensorWindow: {},
    cdmVersionRange: '>=5.0.0',
  }
}

