import { createPinia, setActivePinia, type Pinia } from "pinia";
import { flushPromises, mount } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { D2eSelect } from "@d2e/ui";
import type { WizardDefinition } from "../../types/wizard";
import type { AtlasSource } from "../../api/atlasSourceApi";
import { usePortalPropsStore } from "../../stores/portalProps";
import { useWizardStore } from "../../stores/wizard";
import StepSelection from "../StepSelection.vue";

const mocks = vi.hoisted(() => ({
  getWizardDefinitions: vi.fn(),
  listAtlasSources: vi.fn(),
  publishAtlasSourceSelection: vi.fn(),
  listDashboardNames: vi.fn(),
}));

vi.mock("../../api/wizardDashboardApi", () => ({ listDashboardNames: mocks.listDashboardNames }));

vi.mock("../../config/wizardDefinitions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/wizardDefinitions")>()),
  getWizardDefinitions: mocks.getWizardDefinitions,
}));

vi.mock("../../api/atlasSourceApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/atlasSourceApi")>()),
  listAtlasSources: mocks.listAtlasSources,
  publishAtlasSourceSelection: mocks.publishAtlasSourceSelection,
}));

const wizard = (id: string, name: string, description = `${name} description`, extra = {}): WizardDefinition =>
  ({ id, name, description, steps: [], ...extra }) as unknown as WizardDefinition;

const source = (sourceKey: string, sourceName: string): AtlasSource => ({
  sourceId: 1,
  sourceKey,
  sourceName,
  sourceDialect: "postgresql",
});

const CARD = '[data-testid="wizard-card"]';
const LIST_ROW = '[data-testid="wizard-list-row"]';

let pinia: Pinia;

const mountSelection = async (portalProps: Record<string, unknown> = { datasetId: "ds1" }) => {
  usePortalPropsStore().applyProps(portalProps);
  const wrapper = mount(StepSelection, { global: { plugins: [pinia, createVuetify()] } });
  await flushPromises();
  return wrapper;
};

describe("StepSelection", () => {
  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    vi.stubEnv("DEV", false);
    mocks.getWizardDefinitions.mockResolvedValue([wizard("cohort", "Cohort"), wizard("survival", "Survival")]);
    mocks.listDashboardNames.mockResolvedValue(new Set(["cohort", "survival", "hidden", "new", "old"]));
    mocks.listAtlasSources.mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe("loading wizards", () => {
    it("shows a loading state until the definitions arrive", async () => {
      mocks.getWizardDefinitions.mockReturnValue(new Promise(() => {}));
      const wrapper = await mountSelection();

      expect(wrapper.get('[role="status"]').text()).toBe("Loading wizards...");
    });

    it("shows a card per wizard, loaded for the current dataset", async () => {
      const wrapper = await mountSelection();

      expect(mocks.getWizardDefinitions).toHaveBeenCalledWith("ds1");
      expect(wrapper.findAll(CARD).map((card) => card.get("h3").text())).toEqual(["Cohort", "Survival"]);
    });

    it("hides wizards that are not shown in the wizard app", async () => {
      mocks.getWizardDefinitions.mockResolvedValue([
        wizard("cohort", "Cohort"),
        wizard("hidden", "Hidden", "", { surfaces: ["cohortBuilder"] }),
      ]);
      const wrapper = await mountSelection();

      expect(wrapper.text()).toContain("Cohort");
      expect(wrapper.text()).not.toContain("Hidden");
    });

    it("reloads when the dataset changes", async () => {
      await mountSelection();
      usePortalPropsStore().applyProps({ datasetId: "ds2" });
      await flushPromises();

      expect(mocks.getWizardDefinitions).toHaveBeenLastCalledWith("ds2");
    });

    it("ignores a response that arrives after a newer request", async () => {
      let resolveFirst: (value: WizardDefinition[]) => void = () => {};
      mocks.getWizardDefinitions
        .mockReturnValueOnce(new Promise((resolve) => (resolveFirst = resolve)))
        .mockResolvedValueOnce([wizard("new", "New dataset wizard")]);

      const wrapper = await mountSelection();
      usePortalPropsStore().applyProps({ datasetId: "ds2" });
      await flushPromises();
      resolveFirst([wizard("old", "Old dataset wizard")]);
      await flushPromises();

      expect(wrapper.text()).toContain("New dataset wizard");
      expect(wrapper.text()).not.toContain("Old dataset wizard");
    });

    it("shows the error and retries", async () => {
      mocks.getWizardDefinitions.mockRejectedValueOnce(new Error("Network down"));
      const wrapper = await mountSelection();

      expect(wrapper.get('[role="alert"]').text()).toBe("Error: Network down");

      await wrapper
        .findAll("button")
        .find((button) => button.text() === "Retry")!
        .trigger("click");
      await flushPromises();

      expect(wrapper.find('[role="alert"]').exists()).toBe(false);
      expect(wrapper.findAll(CARD)).toHaveLength(2);
    });

    it("says so when there are no wizards", async () => {
      mocks.getWizardDefinitions.mockResolvedValue([]);
      const wrapper = await mountSelection();

      expect(wrapper.text()).toContain("No wizards available");
    });
  });

  describe("wizards without a dashboard", () => {
    const names = (wrapper: Awaited<ReturnType<typeof mountSelection>>) =>
      wrapper.findAll(`${CARD} h3`).map((title) => title.text());

    it("shows only the wizards that have a dashboard in the data source", async () => {
      mocks.listDashboardNames.mockResolvedValue(new Set(["survival", "not-configured"]));
      const wrapper = await mountSelection();

      expect(mocks.listDashboardNames).toHaveBeenCalledWith("ds1");
      expect(names(wrapper)).toEqual(["Survival"]);
    });

    it("searches only the wizards in the list", async () => {
      mocks.listDashboardNames.mockResolvedValue(new Set(["survival"]));
      const wrapper = await mountSelection();
      await wrapper.get('input[aria-label="Search wizards"]').setValue("cohort");

      expect(wrapper.text()).toContain("No wizards match your search");
    });

    it("shows the empty state when no wizard has a dashboard", async () => {
      mocks.listDashboardNames.mockResolvedValue(new Set());
      const wrapper = await mountSelection();

      expect(wrapper.text()).toContain("No wizards available");
      expect(wrapper.find('[data-testid="wizard-grid"]').exists()).toBe(false);
    });

    it("shows the error, not the empty state, when the dashboards fail to load, and retries", async () => {
      mocks.listDashboardNames.mockRejectedValueOnce(new Error("Dashboards down"));
      const wrapper = await mountSelection();

      expect(wrapper.get('[role="alert"]').text()).toBe("Error: Dashboards down");
      expect(wrapper.text()).not.toContain("No wizards available");

      await wrapper
        .findAll("button")
        .find((button) => button.text() === "Retry")!
        .trigger("click");
      await flushPromises();

      expect(names(wrapper)).toEqual(["Cohort", "Survival"]);
    });

    it("updates the list when the data source changes", async () => {
      mocks.listDashboardNames.mockImplementation(async (id: string) => new Set([id === "ds1" ? "cohort" : "survival"]));
      const wrapper = await mountSelection();
      expect(names(wrapper)).toEqual(["Cohort"]);

      usePortalPropsStore().applyProps({ datasetId: "ds2" });
      await flushPromises();

      expect(names(wrapper)).toEqual(["Survival"]);
    });

    it("does not ask for the dashboards on the standalone dev page", async () => {
      vi.stubEnv("DEV", true);
      const wrapper = await mountSelection();

      expect(mocks.listDashboardNames).not.toHaveBeenCalled();
      expect(names(wrapper)).toEqual(["Cohort", "Survival"]);
    });
  });

  describe("search and view mode", () => {
    it("filters the wizards by the search text", async () => {
      const wrapper = await mountSelection();
      await wrapper.get('input[aria-label="Search wizards"]').setValue("surv");

      expect(wrapper.findAll(`${CARD} h3`).map((title) => title.text())).toEqual(["Survival"]);
    });

    it("says so when nothing matches the search", async () => {
      const wrapper = await mountSelection();
      await wrapper.get('input[aria-label="Search wizards"]').setValue("zzz");

      expect(wrapper.text()).toContain("No wizards match your search");
    });

    it("switches between the grid and the list", async () => {
      const wrapper = await mountSelection();
      expect(wrapper.find('[data-testid="wizard-grid"]').exists()).toBe(true);

      await wrapper.get('button[aria-label="List view"]').trigger("click");

      expect(wrapper.find('[data-testid="wizard-grid"]').exists()).toBe(false);
      expect(wrapper.findAll(`${LIST_ROW} span:first-child`).map((name) => name.text())).toEqual([
        "Cohort",
        "Survival",
      ]);
    });
  });

  describe("selecting a wizard", () => {
    it("selects a wizard on card click", async () => {
      const wrapper = await mountSelection();
      const selectWizard = vi.spyOn(useWizardStore(), "selectWizard").mockResolvedValue();

      await wrapper.get('[aria-label="Select Survival wizard"]').trigger("click");

      expect(selectWizard).toHaveBeenCalledWith("survival");
    });

    it.each(["Enter", " "])("selects a wizard with the %j key", async (key) => {
      const wrapper = await mountSelection();
      const selectWizard = vi.spyOn(useWizardStore(), "selectWizard").mockResolvedValue();

      await wrapper.get('[aria-label="Select Cohort wizard"]').trigger("keydown", { key });

      expect(selectWizard).toHaveBeenCalledWith("cohort");
    });

    it("selects a wizard from a list row", async () => {
      const wrapper = await mountSelection();
      const selectWizard = vi.spyOn(useWizardStore(), "selectWizard").mockResolvedValue();
      await wrapper.get('button[aria-label="List view"]').trigger("click");

      await wrapper.get(`${LIST_ROW}[aria-label="Select Cohort wizard"]`).trigger("click");

      expect(selectWizard).toHaveBeenCalledWith("cohort");
    });

    it("shows an error when the wizard fails to load", async () => {
      const wrapper = await mountSelection();
      vi.spyOn(useWizardStore(), "selectWizard").mockRejectedValue(new Error("nope"));

      await wrapper.get('[aria-label="Select Cohort wizard"]').trigger("click");
      await flushPromises();

      expect(wrapper.get('[role="alert"]').text()).toBe("Error: Failed to load wizard. Please try again.");
    });
  });

  describe("portal layout", () => {
    it("shows the portal header and no data source select", async () => {
      const wrapper = await mountSelection();

      expect(wrapper.text()).toContain("Getting started");
      expect(wrapper.findComponent(D2eSelect).exists()).toBe(false);
      expect(mocks.listAtlasSources).not.toHaveBeenCalled();
    });
  });

  describe("Atlas layout", () => {
    const getToken = async () => "token";

    it("asks for a data source before loading wizards", async () => {
      const wrapper = await mountSelection({ isAtlas: true, getToken });

      expect(wrapper.text()).toContain("Select a data source to view wizards");
      expect(mocks.getWizardDefinitions).not.toHaveBeenCalled();
    });

    it("lists the Atlas sources, sorted by name, with the current one selected", async () => {
      mocks.listAtlasSources.mockResolvedValue([source("b", "Beta"), source("a", "Alpha")]);
      const wrapper = await mountSelection({ isAtlas: true, getToken, datasetId: "b" });
      const select = wrapper.getComponent(D2eSelect);

      expect(mocks.listAtlasSources).toHaveBeenCalledWith(getToken);
      expect(select.props("items")).toEqual([
        { value: "a", label: "Alpha" },
        { value: "b", label: "Beta" },
      ]);
      expect(select.props("modelValue")).toBe("b");
      expect(select.props("disabled")).toBe(false);
      expect(mocks.publishAtlasSourceSelection).not.toHaveBeenCalled();
    });

    it("falls back to the first source when the current dataset is not available", async () => {
      mocks.listAtlasSources.mockResolvedValue([source("b", "Beta"), source("a", "Alpha")]);
      await mountSelection({ isAtlas: true, getToken, appId: "app", datasetId: "gone" });

      expect(mocks.publishAtlasSourceSelection).toHaveBeenCalledWith("app", "a");
    });

    it("publishes the chosen source", async () => {
      mocks.listAtlasSources.mockResolvedValue([source("a", "Alpha"), source("b", "Beta")]);
      const wrapper = await mountSelection({ isAtlas: true, getToken, appId: "app", datasetId: "a" });

      wrapper.getComponent(D2eSelect).vm.$emit("update:modelValue", "b");
      wrapper.getComponent(D2eSelect).vm.$emit("update:modelValue", "a");

      expect(mocks.publishAtlasSourceSelection).toHaveBeenCalledTimes(1);
      expect(mocks.publishAtlasSourceSelection).toHaveBeenCalledWith("app", "b");
    });

    it("disables the select and says so when there are no sources", async () => {
      const wrapper = await mountSelection({ isAtlas: true, getToken, datasetId: "a" });
      const select = wrapper.getComponent(D2eSelect);

      expect(select.props("disabled")).toBe(true);
      expect(select.props("placeholder")).toBe("No data sources available");
    });

    it("shows an error when the sources fail to load", async () => {
      mocks.listAtlasSources.mockRejectedValue(new Error("401"));
      const wrapper = await mountSelection({ isAtlas: true, getToken, datasetId: "a" });

      expect(wrapper.get('[data-testid="source-error"]').text()).toBe("Unable to load data sources");
    });
  });
});
