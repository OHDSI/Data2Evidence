/**
 * API contract snapshots for the wizards port (#3678).
 *
 * For every wizard shipped in wizards-config.json and
 * wizards-config-hana-lean.json, a fixed set of answers must keep producing
 * the same deep link and the same bookmark + dashboard payload. The port
 * must not change these; a snapshot change here is a contract change and
 * needs its own commit and an entry in VUE_PORT_PLAN.md §6.
 */
import { describe, expect, it } from "vitest";
import defaultConfig from "../../../wizards-config.json";
import hanaLeanConfig from "../../../wizards-config-hana-lean.json";
import { buildWizardSubmitPayload, generateFormSubmitDeepLink } from "../../utils/deepLinks";
import type { FieldDefinition, WizardConfig } from "../../types/wizard";
import { DATASET_ID, configMeta } from "./stepForm.fixtures";

const sampleValue: Record<FieldDefinition["type"], string> = {
  num: "[50-80]",
  text: "Hypertension",
  datetime: "2020-01-01",
  time: "2020-01-01",
  yearRange: "",
};

/** Answers every field with a fixed, valid value. */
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
      // Alternate so both exclude-descendants branches are covered.
      formData[`${field.id}_excludeDescendants`] = field.id.endsWith("1");
    }
  }
  return { formData, displayValues };
}

const configFiles = {
  "wizards-config.json": defaultConfig,
  "wizards-config-hana-lean.json": hanaLeanConfig,
} as const;

describe.each(Object.entries(configFiles))("contract: %s", (fileName, file) => {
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
