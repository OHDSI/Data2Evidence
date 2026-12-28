import { describe, expect, it } from "vitest";
import standardConfig from "../../../wizards-config.json";
import hanaConfig from "../../../wizards-config-hana.json";
import hanaLeanConfig from "../../../wizards-config-hana-lean.json";

interface TemplateField {
  id: string;
  type: string;
  label?: string;
  allowNegative?: boolean;
}

interface TemplateWizard {
  id: string;
  fields: TemplateField[];
}

interface TemplateConfig {
  wizards: TemplateWizard[];
}

function getNumericPolicies(config: TemplateConfig): Map<string, boolean | undefined> {
  return new Map(
    config.wizards.flatMap((wizard) =>
      wizard.fields
        .filter((field) => field.type === "num")
        .map((field) => [`${wizard.id}:${field.id}`, field.allowNegative] as const),
    ),
  );
}

describe("Wizard config templates", () => {
  it.each([
    ["standard", standardConfig],
    ["HANA", hanaConfig],
    ["HANA Lean", hanaLeanConfig],
  ])("marks every current %s numeric field as non-negative", (_name, config) => {
    const policies = [...getNumericPolicies(config).values()];

    expect(policies.length).toBeGreaterThan(0);
    expect(policies.every((allowNegative) => allowNegative === false)).toBe(true);
  });

  it.each([
    ["standard", standardConfig],
    ["HANA", hanaConfig],
    ["HANA Lean", hanaLeanConfig],
  ])("spells out the respiratory rate label in every %s wizard", (_name, config) => {
    const labels = (config as TemplateConfig).wizards
      .flatMap((wizard) => wizard.fields)
      .filter((field) => field.id === "respRate")
      .map((field) => field.label);

    expect(labels.length).toBeGreaterThan(0);
    labels.forEach((label) => expect(label).toBe("Respiratory Rate"));
  });

  it("keeps equivalent fields aligned across templates", () => {
    const standardPolicies = getNumericPolicies(standardConfig);
    const hanaPolicies = getNumericPolicies(hanaConfig);
    const hanaLeanPolicies = getNumericPolicies(hanaLeanConfig);

    standardPolicies.forEach((allowNegative, fieldKey) => {
      expect(hanaPolicies.get(fieldKey), fieldKey).toBe(allowNegative);
      expect(hanaLeanPolicies.get(fieldKey), fieldKey).toBe(allowNegative);
    });
  });
});
