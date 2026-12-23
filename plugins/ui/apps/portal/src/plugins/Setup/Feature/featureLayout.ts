import { i18nKeys } from "../../../contexts/app-context/states";

type I18nKey = keyof typeof i18nKeys;

export interface FeatureRow {
  /** The flag's key, as stored by the backend. */
  feature: string;
  nameKey: I18nKey;
  /** Optional; without it the row shows the name only. */
  descriptionKey?: I18nKey;
  /**
   * Sub-features, shown indented under this flag. Turning this flag on or off
   * turns them all on or off; turning a sub-feature on turns this flag on.
   * One level only: a sub-feature has no sub-features of its own.
   */
  subFeatures?: FeatureRow[];
}

export interface FeatureGroup {
  id: string;
  titleKey: I18nKey;
  rows: FeatureRow[];
}

// The groups and rows of Setup > Feature flags, in display order. The backend
// only knows each flag's key and value; how the page groups and describes them
// lives here. A flag the backend returns that is not in this list is still
// shown, under "Other", so a new flag is never left off the page. The
// main/sub-feature pairs only exist on this page: the backend and the code
// that reads the flags treat every flag on its own.
export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: "data-sources",
    titleKey: "FEATURE__GROUP_DATA_SOURCES",
    rows: [
      {
        feature: "datasetSearch",
        nameKey: "FEATURE__DATASET_SEARCH",
        descriptionKey: "FEATURE__DATASET_SEARCH_DESCRIPTION",
      },
      {
        feature: "datasetFilter",
        nameKey: "FEATURE__DATASET_FILTER",
        descriptionKey: "FEATURE__DATASET_FILTER_DESCRIPTION",
      },
      {
        feature: "fhirServer",
        nameKey: "FEATURE__FHIR_SERVER",
        descriptionKey: "FEATURE__FHIR_SERVER_DESCRIPTION",
      },
    ],
  },
  {
    id: "researcher-portal",
    titleKey: "FEATURE__GROUP_RESEARCHER_PORTAL",
    rows: [
      {
        feature: "conceptSets",
        nameKey: "FEATURE__CONCEPTS",
        descriptionKey: "FEATURE__CONCEPTS_DESCRIPTION",
        subFeatures: [
          {
            feature: "conceptRecordCounts",
            nameKey: "FEATURE__CONCEPT_RECORD_COUNTS",
            descriptionKey: "FEATURE__CONCEPT_RECORD_COUNTS_DESCRIPTION",
          },
        ],
      },
      {
        feature: "dataExploration",
        nameKey: "FEATURE__DATA_EXPLORATION",
        descriptionKey: "FEATURE__DATA_EXPLORATION_DESCRIPTION",
        subFeatures: [
          {
            feature: "adminOnlySharing",
            nameKey: "FEATURE__ADMIN_ONLY_SHARING",
            descriptionKey: "FEATURE__ADMIN_ONLY_SHARING_DESCRIPTION",
          },
        ],
      },
      { feature: "cohort", nameKey: "FEATURE__COHORT", descriptionKey: "FEATURE__COHORT_DESCRIPTION" },
      {
        feature: "strategus",
        nameKey: "FEATURE__STRATEGUS",
        descriptionKey: "FEATURE__STRATEGUS_DESCRIPTION",
        subFeatures: [
          { feature: "wizards", nameKey: "FEATURE__WIZARDS", descriptionKey: "FEATURE__WIZARDS_DESCRIPTION" },
          { feature: "shinyLive", nameKey: "FEATURE__DASHBOARD", descriptionKey: "FEATURE__DASHBOARD_DESCRIPTION" },
        ],
      },
      { feature: "sibyl", nameKey: "FEATURE__SIBYL", descriptionKey: "FEATURE__SIBYL_DESCRIPTION" },
    ],
  },
  {
    id: "ai",
    titleKey: "FEATURE__GROUP_AI",
    rows: [
      {
        feature: "aiConfigManagement",
        nameKey: "FEATURE__AI_CONFIG_MANAGEMENT",
        descriptionKey: "FEATURE__AI_CONFIG_MANAGEMENT_DESCRIPTION",
      },
      { feature: "pythia", nameKey: "FEATURE__PYTHIA", descriptionKey: "FEATURE__PYTHIA_DESCRIPTION" },
      {
        feature: "mappingSuggestion",
        nameKey: "FEATURE__DATA_MAPPING_SUGGESTION",
        descriptionKey: "FEATURE__DATA_MAPPING_SUGGESTION_DESCRIPTION",
      },
    ],
  },
];

/** Every row of the layout, sub-features included, in display order. */
export const allLayoutRows = (groups: FeatureGroup[] = FEATURE_GROUPS): FeatureRow[] =>
  groups.flatMap((g) => g.rows.flatMap((r) => [r, ...(r.subFeatures ?? [])]));
