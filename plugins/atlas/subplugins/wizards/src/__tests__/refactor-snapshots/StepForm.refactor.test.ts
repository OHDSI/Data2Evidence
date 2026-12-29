import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import * as deepLinks from "../../utils/deepLinks";
import { resetWizardMocks, wizardMocks } from "../support/wizardMocks";
import {
  alerts,
  field,
  fillValidForm,
  mountStepForm,
  submit,
  waitForTypeaheads,
  type MountedStepForm,
} from "../support/mountStepForm";
import { markup } from "./markup";

vi.mock("../../config/wizardDefinitions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/wizardDefinitions")>()),
  getWizardById: (...args: unknown[]) => (wizardMocks.getWizardById as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../config/cdwConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/cdwConfig")>()),
  fetchCdwConfig: (...args: unknown[]) => (wizardMocks.fetchCdwConfig as (...a: unknown[]) => unknown)(...args),
  fetchAttributeValues: (...args: unknown[]) =>
    (wizardMocks.fetchAttributeValues as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../api/atlasSourceApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/atlasSourceApi")>()),
  listAtlasSources: (...args: unknown[]) => (wizardMocks.listAtlasSources as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../services/wizardDashboardFlow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/wizardDashboardFlow")>()),
  runWizardDashboardFlow: (...args: unknown[]) =>
    (wizardMocks.runWizardDashboardFlow as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("../../api/wizardCohortApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/wizardCohortApi")>()),
  listPatientAnalyticsCohorts: async () => [],
}));

describe("StepForm refactor snapshots", () => {
  let form: MountedStepForm | undefined;
  const user = userEvent.setup();

  const mount = async () => {
    form = await mountStepForm();
    await waitForTypeaheads(form);
    return form;
  };
  const formMarkup = () => markup(within(form!.container).getByRole("form"));

  beforeEach(() => {
    resetWizardMocks();
    Element.prototype.scrollIntoView = () => {};
  });

  afterEach(() => {
    vi.restoreAllMocks();
    form?.unmount();
    form = undefined;
  });

  describe("what the form sends", () => {
    it("builds the same dashboard payload", async () => {
      const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
      await mount();
      await fillValidForm(form!);
      await submit(form!);
      await waitFor(() => expect(payloadSpy).toHaveBeenCalledTimes(1));
      await expect(JSON.stringify(payloadSpy.mock.results[0].value, null, 2)).toMatchFileSnapshot(
        "./__snapshots__/stepForm.dashboard-payload.json",
      );
    });

    it("submits the same form data, including empty and group-limited fields", async () => {
      const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
      await mount();
      await fillValidForm(form!);
      await user.type(field(form!, "Height"), "180");
      await user.type(field(form!, "Weight"), "80");
      await waitFor(() => expect(field(form!, "BMI").disabled).toBe(true));
      await submit(form!);
      await waitFor(() => expect(payloadSpy).toHaveBeenCalledTimes(1));
      const [, formData, , , , , , , displayValues] = payloadSpy.mock.calls[0];
      const sorted = Object.fromEntries(
        Object.entries(formData as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => [key, value === undefined ? "<undefined>" : value]),
      );
      await expect(JSON.stringify({ formData: sorted, displayValues }, null, 2)).toMatchFileSnapshot(
        "./__snapshots__/stepForm.submitted-form-data.json",
      );
    });
  });

  describe("markup", () => {
    it("renders the form when first shown", async () => {
      await mount();
      await expect(formMarkup()).toMatchFileSnapshot("./__snapshots__/stepForm.initial.html");
    });

    it("renders the errors after an empty submit", async () => {
      await mount();
      await submit(form!);
      await waitFor(() => expect(alerts(form!).length).toBeGreaterThan(0));
      await expect(formMarkup()).toMatchFileSnapshot("./__snapshots__/stepForm.errors.html");
    });

    it("renders the filled form, with the group limit and exclude-descendants option", async () => {
      await mount();
      await fillValidForm(form!);
      await user.type(field(form!, "Height"), "180");
      await user.type(field(form!, "Weight"), "80");
      await waitFor(() => expect(field(form!, "BMI").disabled).toBe(true));
      await user.click(document.body);
      await expect(formMarkup()).toMatchFileSnapshot("./__snapshots__/stepForm.filled.html");
    });
  });
});
