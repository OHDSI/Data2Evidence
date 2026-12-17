import wizardsConfig from "../../../wizards-config.json";
import type { CdwConfig, ConfigMeta } from "../../config/cdwConfig";
import type { AtlasSource } from "../../api/atlasSourceApi";
import type { WizardConfig, WizardDefinition, WizardStepConfig } from "../../types/wizard";

/**
 * Fixtures for the StepForm scenarios.
 *
 * The wizard is the real "Calculate Incidence" entry from wizards-config.json,
 * so the scenarios exercise the shipped layout: sections, a max-answered group,
 * numeric, typeahead (strict and free-text) and year-range fields.
 */

// Same single form step that config/wizardDefinitions.ts adds to every wizard.
const FORM_STEP: WizardStepConfig = {
  id: "form",
  type: "form",
  title: "Form",
  config: { submitLabel: "Generate", submitAction: "deep-link" },
};

const toDefinition = (config: WizardConfig): WizardDefinition => ({ ...config, steps: [FORM_STEP] });

const configs = (wizardsConfig as unknown as { wizards: WizardConfig[] }).wizards;

export const incidenceWizard: WizardDefinition = toDefinition(configs.find((w) => w.id === "calculate-incidence")!);

export const DATASET_ID = "dataset-1";

export const configMeta: ConfigMeta = { configId: "config-1", configVersion: "1" } as ConfigMeta;

export const cdwConfig = { chartOptions: {}, patient: { attributes: {}, interactions: {} } } as unknown as CdwConfig;

export const GENDER_PATH = "patient.attributes.Gender_concept_name";
export const CONDITION_PATH = "patient.interactions.conditionoccurrence.attributes.wizard_condition_concept_search";

/** Values the typeahead receives from fetchAttributeValues, per attribute path. */
export const attributeValues: Record<string, Array<{ label: string; value: string }>> = {
  [GENDER_PATH]: [
    { label: "Female", value: "8532" },
    { label: "Male", value: "8507" },
  ],
  [CONDITION_PATH]: [
    { label: "Hypertension", value: "Hypertension" },
    { label: "Asthma", value: "Asthma" },
  ],
};

export const atlasSources: AtlasSource[] = [
  { sourceId: 1, sourceKey: DATASET_ID, sourceName: "OMOP Demo", sourceDialect: "postgresql" },
];
