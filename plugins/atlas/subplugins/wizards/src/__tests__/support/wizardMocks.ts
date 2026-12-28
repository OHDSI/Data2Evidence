import { vi } from "vitest";
import { atlasSources, attributeValues, cdwConfig, configMeta } from "./wizardFixtures";

export const wizardMocks = {
  getWizardById: vi.fn(),
  fetchCdwConfig: vi.fn(),
  fetchAttributeValues: vi.fn(),
  listAtlasSources: vi.fn(),
  runWizardDashboardFlow: vi.fn(),
};

export function resetWizardMocks(): void {
  wizardMocks.getWizardById.mockReset();
  wizardMocks.fetchCdwConfig.mockReset().mockResolvedValue({ config: cdwConfig, meta: configMeta });
  wizardMocks.fetchAttributeValues
    .mockReset()
    .mockImplementation(async (path: string, _meta: unknown, _datasetId: unknown, query = "") => {
      const values = attributeValues[path] ?? [];
      const q = String(query).toLowerCase();
      return q ? values.filter((v) => v.label.toLowerCase().includes(q)) : values;
    });
  wizardMocks.listAtlasSources.mockReset().mockResolvedValue(atlasSources);
  wizardMocks.runWizardDashboardFlow.mockReset().mockReturnValue(new Promise(() => {}));
}
