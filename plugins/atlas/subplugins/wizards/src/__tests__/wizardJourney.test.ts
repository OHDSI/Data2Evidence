import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createVuetify } from "vuetify";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import wizardsConfig from "../../wizards-config.json";
import hanaWizardsConfig from "../../wizards-config-hana.json";
import App from "../App.vue";
import { usePortalPropsStore } from "../stores/portalProps";
import { shinyMessage } from "./support/dashboardFixtures";
import { ATLAS_PROPS } from "./support/mountStepForm";

const server = vi.hoisted(() => {
  vi.stubEnv("DEV", false);
  return { get: vi.fn(), post: vi.fn() };
});

vi.mock("../axios/request", () => ({ default: server, setTokenGetter: vi.fn() }));

const TARGETS = [
  {
    database: "Postgres",
    wizards: wizardsConfig,
    genderPath: "patient.attributes.Gender_concept_name",
    conditionPath: "patient.interactions.conditionoccurrence.attributes.wizard_condition_concept_search",
  },
  {
    database: "HANA",
    wizards: hanaWizardsConfig,
    genderPath: "patient.attributes.Gender",
    conditionPath: "patient.interactions.conditionoccurrence.attributes.condition_source_concept_code",
  },
];

const BOOKMARK_URL = "/d2e/analytics-svc/api/services/bookmark";
const COHORT_URL = "/d2e/analytics-svc/api/services/cohort";

const sentTo = (url: string) => server.post.mock.calls.filter(([called]) => called === url).map(([, body]) => body);

function mockServer({ wizards, genderPath, conditionPath }: (typeof TARGETS)[number], datasetId: string) {
  const values: Record<string, { value: string; text: string }[]> = {
    [genderPath]: [
      { value: "FEMALE", text: "FEMALE" },
      { value: "MALE", text: "MALE" },
    ],
    [conditionPath]: [
      { value: "10509002", text: "Acute bronchitis" },
      { value: "195967001", text: "Asthma" },
    ],
  };
  const meta = { configId: "pa", configVersion: "A", dependentConfig: { configId: "cdm", configVersion: "A" } };
  const answers: Record<string, (params: Record<string, string>) => unknown> = {
    "/d2e/pa-config-svc/wizards/config": () => wizards,
    "/d2e/analytics-svc/pa/services/analytics.xsjs": () => [{ config: { patient: { attributes: {} } }, meta }],
    "/d2e/system-portal/dataset/dashboard-codes": () => [{ name: "calculate-incidence" }],
    "/d2e/analytics-svc/api/services/values": ({ attributePath, searchQuery }) => ({
      data: (values[attributePath] ?? []).filter(({ text }) => text.toLowerCase().includes(searchQuery.toLowerCase())),
    }),
    "/d2e/d2e-webapi/cohortdefinition": () => [],
    "/WebAPI/source/sources": () => [
      { sourceId: 1, sourceKey: datasetId, sourceName: "Demo dataset", sourceDialect: "postgresql" },
    ],
    "/usermgmt/api/me/roles": () => ({ datasetRoles: [{ datasetId, role: "STUDY_RESEARCHER" }] }),
    [BOOKMARK_URL]: () => ({ status: "success", bmkId: "bookmark-1" }),
    [COHORT_URL]: () => ({ cohortDefinitionId: 42 }),
  };
  const answer = async (url: string, params: Record<string, string> = {}) => {
    if (!answers[url]) throw new Error(`The mock server has no answer for ${url}`);
    return { data: answers[url](params) };
  };
  server.get
    .mockReset()
    .mockImplementation((url: string, config?: { params?: Record<string, string> }) => answer(url, config?.params));
  server.post.mockReset().mockImplementation((url: string) => answer(url));
}

describe("a researcher generates a dashboard with the Calculate Incidence wizard", { timeout: 30_000 }, () => {
  const user = userEvent.setup();
  let wrapper: VueWrapper | undefined;

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    wrapper?.unmount();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it.each(TARGETS)("with the $database wizards", async (target) => {
    const datasetId = `demo-${target.database}`;
    mockServer(target, datasetId);
    const pinia = createPinia();
    setActivePinia(pinia);
    usePortalPropsStore().applyProps({ ...ATLAS_PROPS, datasetId });
    wrapper = mount(App, { global: { plugins: [pinia, createVuetify()] }, attachTo: document.body });

    await user.type(await screen.findByRole("searchbox", { name: "Search wizards" }), "incidence");
    await user.click(await screen.findByRole("button", { name: "Select Calculate Incidence wizard" }));
    const form = within(await screen.findByRole("form", { name: "Calculate Incidence form" }));
    const ageRange = form.getByRole<HTMLInputElement>("textbox", { name: /^Age Range/ });
    const condition = await form.findByRole<HTMLInputElement>("combobox", { name: /^Condition 1/ });
    await waitFor(() => expect(condition.placeholder).toBe("Search Condition 1"));
    const choose = async (name: string | RegExp) => {
      await user.click(await screen.findByRole("option", { name }));
      await waitFor(() => expect(screen.queryAllByRole("listbox")).toHaveLength(0));
    };

    await user.click(form.getByRole("button", { name: "Generate" }));
    expect(await form.findByText("From year is required")).toBeTruthy();
    expect(form.getByText("Condition 1 is required")).toBeTruthy();
    expect(server.post).not.toHaveBeenCalled();

    await user.type(ageRange, ">=18");
    await user.click(form.getByRole("combobox", { name: "Gender" }));
    await choose("FEMALE");
    await user.click(document.querySelector("#year_from")!);
    await choose("2000");
    await user.click(document.querySelector("#year_to")!);
    await choose("2020");
    await user.type(condition, "bronch");
    await choose(/^Acute bronchitis/);
    expect(condition.value).toBe("Acute bronchitis (10509002)");

    await user.click(form.getByRole("button", { name: "Generate" }));
    const dashboard = await screen.findByTitle<HTMLIFrameElement>("Wizard analysis dashboard");
    expect(dashboard.src).toContain(`/shiny-live/${datasetId}_cohort_calculate-incidence_python/`);

    expect(sentTo(BOOKMARK_URL)).toHaveLength(1);
    const filter = JSON.stringify(JSON.parse(sentTo(BOOKMARK_URL)[0].bookmark).filter);
    expect(filter).toContain(target.genderPath);
    expect(filter).toContain("FEMALE");
    expect(sentTo(COHORT_URL)).toHaveLength(1);
    expect(JSON.parse(sentTo(COHORT_URL)[0].syntax)).toEqual({ datasetId, bookmarkId: "bookmark-1" });

    const sentToDashboard = vi.spyOn(dashboard.contentWindow!, "postMessage");
    window.dispatchEvent(shinyMessage(dashboard, { type: "SHINYLIVE_READY" }));
    await waitFor(() => expect(sentToDashboard).toHaveBeenCalled());
    expect(sentToDashboard.mock.calls[0][0]).toMatchObject({
      type: "AUTH_TOKEN",
      context: {
        datasetId,
        cohortId: "42",
        wizardConfig: {
          dashboardType: "calculate-incidence",
          year: { from: "2000", to: "2020" },
          conditions: [{ value: "10509002", displayName: "Acute bronchitis", useDescendants: true }],
        },
      },
    });

    await user.click(screen.getByRole("button", { name: "Close dashboard" }));
    await waitFor(() => expect(screen.queryByTitle("Wizard analysis dashboard")).toBeNull());
    expect(ageRange.value).toBe(">=18");
    expect(condition.value).toBe("Acute bronchitis (10509002)");
    await user.click(form.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("button", { name: "Select Calculate Incidence wizard" })).toBeTruthy();
  });
});
