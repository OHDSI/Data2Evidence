import { vi } from "vitest";
import { atlasSources, attributeValues, cdwConfig, configMeta } from "./stepForm.fixtures";

/**
 * Mocks shared by the parity suites.
 *
 * Only the network / service boundaries are replaced. The form logic in
 * utils/ (validation, layout, deep links) is the real code in both suites.
 * Each suite wires these into vi.mock() factories, for example:
 *
 *   vi.mock("../config/cdwConfig", async (orig) => ({
 *     ...(await orig()),
 *     fetchCdwConfig: (...args) => parityMocks.fetchCdwConfig(...args),
 *   }));
 */
export const parityMocks = {
  getWizardById: vi.fn(),
  fetchCdwConfig: vi.fn(),
  fetchAttributeValues: vi.fn(),
  listAtlasSources: vi.fn(),
  runWizardDashboardFlow: vi.fn(),
};

export function resetParityMocks(): void {
  parityMocks.getWizardById.mockReset();
  parityMocks.fetchCdwConfig.mockReset().mockResolvedValue({ config: cdwConfig, meta: configMeta });
  parityMocks.fetchAttributeValues
    .mockReset()
    .mockImplementation(async (path: string, _meta: unknown, _datasetId: unknown, query = "") => {
      const values = attributeValues[path] ?? [];
      const q = String(query).toLowerCase();
      return q ? values.filter((v) => v.label.toLowerCase().includes(q)) : values;
    });
  parityMocks.listAtlasSources.mockReset().mockResolvedValue(atlasSources);
  // The dashboard flow stays in progress, so the modal is open and busy.
  parityMocks.runWizardDashboardFlow.mockReset().mockReturnValue(new Promise(() => {}));
}
