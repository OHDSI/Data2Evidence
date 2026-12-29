import { describe, expect, it } from "vitest";
import defaultConfig from "../../../wizards-config.json";
import hanaConfig from "../../../wizards-config-hana.json";
import hanaLeanConfig from "../../../wizards-config-hana-lean.json";
import { buildWizardSubmitPayload, generateFormSubmitDeepLink } from "../../utils/deepLinks";
import type { FieldDefinition, WizardConfig } from "../../types/wizard";
import { DATASET_ID, configMeta } from "../support/wizardFixtures";

const sampleValue: Record<FieldDefinition["type"], string> = {
  num: "[50-80]",
  text: "Hypertension",
  datetime: "2020-01-01",
  time: "2020-01-01",
  yearRange: "",
};

function answerAll(fields: FieldDefinition[]) {
  const formData: Record<string, unknown> = {};
  const displayValues: Record<string, string> = {};
  for (const field of fields) {
    if (field.type === "yearRange") {
      formData[`${field.id}_from`] = "2010";
      formData[`${field.id}_to`] = "2020";
      continue;
    }
    formData[field.id] = sampleValue[field.type];
    if (field.configPath) displayValues[field.id] = `${field.label} display`;
    if (field.id.startsWith("condition")) {
      formData[`${field.id}_excludeDescendants`] = field.id.endsWith("1");
    }
  }
  return { formData, displayValues };
}

const configFiles = {
  "wizards-config.json": defaultConfig,
  "wizards-config-hana.json": hanaConfig,
  "wizards-config-hana-lean.json": hanaLeanConfig,
} as const;

describe.each(Object.entries(configFiles))("contract refactor snapshots: %s", (fileName, file) => {
  const wizards = (file as unknown as { wizards: WizardConfig[] }).wizards;

  it.each(wizards.map((w) => [w.id, w] as const))("%s", async (wizardId, wizard) => {
    const mriFields = wizard.fields.filter((f) => !f.isWizardField);
    const wizardFields = wizard.fields.filter((f) => f.isWizardField);
    const { formData, displayValues } = answerAll(wizard.fields);
    const args = [
      mriFields,
      formData,
      configMeta,
      DATASET_ID,
      undefined,
      undefined,
      wizardFields,
      wizardId,
      displayValues,
    ] as const;

    const payload = buildWizardSubmitPayload(...args);
    const deepLink = generateFormSubmitDeepLink(...args);

    await expect(JSON.stringify({ payload, deepLink }, null, 2)).toMatchFileSnapshot(
      `./__snapshots__/contract/${fileName.replace(".json", "")}/${wizardId}.json`,
    );
  });
});
