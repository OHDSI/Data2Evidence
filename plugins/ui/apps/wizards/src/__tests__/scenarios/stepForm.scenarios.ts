import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import * as deepLinks from "../../utils/deepLinks";
import { CONDITION_PATH, DATASET_ID, GENDER_PATH, incidenceWizard } from "./stepForm.fixtures";
import { markup } from "./markup";
import { scenarioMocks, resetScenarioMocks } from "./stepForm.mocks";
import type { StepFormAdapter, StepFormHarness, StepFormMountOptions } from "./stepFormHarness";

/**
 * Behaviour of the wizard form step, written once and run against every
 * StepForm implementation. The expectations and snapshots were recorded from
 * the React StepForm before the Vue port replaced it (#3678).
 *
 * Rules for this file:
 * - Query the DOM the way a user perceives it: roles, labels, visible text.
 * - No framework imports, no component internals, no CSS class names.
 * - A scenario only changes when the behaviour is meant to change, and that
 *   change is recorded in VUE_PORT_PLAN.md §6 first.
 */

const ATLAS_PROPS = { isAtlas: true, datasetId: DATASET_ID, username: "admin", getToken: async () => "token" };

/** Matches a field label as rendered: "Age Range *" or "Gender" (project#131 dropped the colon). */
const labelOf = (label: string) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\*)?$`);

export function defineStepFormScenarios(adapter: StepFormAdapter): void {
  describe(`StepForm (${adapter.name})`, () => {
    let harness: StepFormHarness | undefined;
    const user = userEvent.setup();

    const mount = async (options: Partial<StepFormMountOptions> = {}) => {
      harness = await adapter.mount({ wizard: incidenceWizard, portalProps: ATLAS_PROPS, ...options });
      return harness;
    };
    const view = () => within(harness!.container);
    const page = () => within(document.body);
    const field = (label: string) => view().getByLabelText(labelOf(label)) as HTMLInputElement;
    const alerts = () =>
      view()
        .queryAllByRole("alert")
        .map((el) => el.textContent?.trim());
    /** The Atlas source name, shown either as visible text or as a read-only input value. */
    const showsSourceName = (name: string) => !!(view().queryByText(name) || view().queryByDisplayValue(name));
    const primaryAction = () => view().getByRole("button", { name: "Generate" });
    const submit = () => user.click(primaryAction());

    const fillValidForm = async () => {
      await user.type(field("Age Range"), ">=60");
      await adapter.driver.chooseYear(harness!, "year", "from", "2010");
      await adapter.driver.chooseYear(harness!, "year", "to", "2020");
      await user.type(field("Condition 1"), "Diabetes");
    };

    beforeEach(() => {
      resetScenarioMocks();
      // jsdom has no layout; the form scrolls invalid groups into view.
      Element.prototype.scrollIntoView = () => {};
    });

    afterEach(() => {
      vi.restoreAllMocks();
      harness?.unmount();
      harness = undefined;
    });

    describe("layout", () => {
      it("shows the wizard name, description and form note", async () => {
        await mount();
        expect(view().getByRole("heading", { level: 2, name: "Calculate Incidence" })).toBeTruthy();
        expect(view().getByText(incidenceWizard.description)).toBeTruthy();
        expect(view().getByText(incidenceWizard.formNote!)).toBeTruthy();
      });

      it("numbers the sections in config order", async () => {
        await mount();
        const titles = ["Person", "Measurement", "Conditions"];
        titles.forEach((title, i) => {
          expect(view().getByRole("heading", { level: 2, name: new RegExp(`^${i + 1}\\s*${title}$`) })).toBeTruthy();
        });
      });

      it("marks required fields with an asterisk and leaves optional ones plain", async () => {
        await mount();
        expect(view().getByText(labelOf("Age Range"), { selector: "label" }).textContent).toBe("Age Range *");
        expect(view().getByText(labelOf("Gender"), { selector: "label" }).textContent).toBe("Gender");
      });

      it("shows the configured placeholder on numeric fields, or the default example", async () => {
        await mount();
        expect(field("Height").placeholder).toBe("cm");
        expect(field("Age Range").placeholder).toBe("e.g. >=60, [50-80]");
      });

      it('shows "Search <label>" in typeahead fields', async () => {
        await mount();
        await waitFor(() => expect(field("Gender").placeholder).toBe("Search Gender"));
      });

      it("lists the valid numeric formats, without the negative line when negatives are not allowed", async () => {
        await mount();
        const button = view().getByRole("button", { name: "Age Range valid formats" });
        const tooltip = harness!.container.querySelector(`#${button.getAttribute("aria-describedby")}`)!;
        expect(tooltip.getAttribute("role")).toBe("tooltip");
        expect(tooltip.textContent).toContain("Enter a single value");
        expect(tooltip.textContent).toContain("E.g: >=60, [50-80]");
        expect(tooltip.textContent).not.toContain("for negative values");
      });

      it("shows the group heading and its requirement hint", async () => {
        await mount();
        expect(view().getByRole("heading", { level: 3, name: "Body measurement" })).toBeTruthy();
        const button = view().getByRole("button", { name: "Body measurement requirements" });
        const tooltip = harness!.container.querySelector(`#${button.getAttribute("aria-describedby")}`)!;
        expect(tooltip.textContent).toBe("Enter up to 2 of Height, Weight, and BMI.");
      });

      it("shows Back, the back icon button and the configured submit label", async () => {
        await mount();
        expect(view().getByRole("button", { name: "Back" })).toBeTruthy();
        expect(view().getByRole("button", { name: "Back to wizard selection" })).toBeTruthy();
        expect(primaryAction()).toBeTruthy();
      });

      it("labels the form with the wizard name", async () => {
        await mount();
        expect(view().getByRole("form", { name: "Calculate Incidence form" })).toBeTruthy();
      });

      it("explains when no wizard is selected", async () => {
        await mount({ wizard: null });
        expect(view().getByText("Error: No wizard selected. Please return to wizard selection.")).toBeTruthy();
      });
    });

    describe("Atlas data source", () => {
      it("shows the name of the selected Atlas source", async () => {
        await mount();
        await waitFor(() => expect(showsSourceName("OMOP Demo")).toBe(true));
        expect(view().getByLabelText("Data source")).toBeTruthy();
      });

      it('shows "Data source unavailable" when the sources cannot be loaded', async () => {
        scenarioMocks.listAtlasSources.mockRejectedValue(new Error("network"));
        await mount();
        await waitFor(() => expect(showsSourceName("Data source unavailable")).toBe(true));
      });

      it("has no data source field outside Atlas", async () => {
        await mount({ portalProps: { datasetId: DATASET_ID } });
        expect(view().queryByLabelText("Data source")).toBeNull();
        expect(scenarioMocks.listAtlasSources).not.toHaveBeenCalled();
      });
    });

    describe("validation timing", () => {
      it("shows no errors before the first submit", async () => {
        await mount();
        await user.type(field("Age Range"), "abc");
        expect(alerts()).toEqual([]);
        expect(field("Age Range").getAttribute("aria-invalid")).toBe("false");
      });

      it("shows every required error on submit and focuses the first invalid field", async () => {
        await mount();
        await submit();
        await waitFor(() =>
          expect(alerts()).toEqual(["Age Range is required", "From year is required", "Condition 1 is required"]),
        );
        await waitFor(() => expect(document.activeElement).toBe(field("Age Range")));
        expect(field("Age Range").getAttribute("aria-invalid")).toBe("true");
        const describedBy = field("Age Range").getAttribute("aria-describedby")!;
        expect(harness!.container.querySelector(`#${describedBy}`)?.textContent).toBe("Age Range is required");
      });

      it("re-checks a field on every change after the first submit", async () => {
        await mount();
        await submit();
        await waitFor(() => expect(alerts()).toContain("Age Range is required"));
        await user.type(field("Age Range"), ">=60");
        await waitFor(() => expect(alerts()).not.toContain("Age Range is required"));
      });

      it("does not open the dashboard while the form is invalid", async () => {
        const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
        await mount();
        await submit();
        await waitFor(() => expect(alerts().length).toBeGreaterThan(0));
        expect(payloadSpy).not.toHaveBeenCalled();
        expect(scenarioMocks.runWizardDashboardFlow).not.toHaveBeenCalled();
        expect(page().queryByRole("dialog")).toBeNull();
      });
    });

    describe("numeric fields", () => {
      it("rejects an expression in the wrong format", async () => {
        await mount();
        await user.type(field("Age Range"), "abc");
        await submit();
        await waitFor(() => expect(alerts()).toContain("Invalid expression. Examples: >=60, >50, [50-80], 60"));
      });

      it("rejects negative values when the field does not allow them", async () => {
        await mount();
        await user.type(field("Age Range"), "-5");
        await submit();
        await waitFor(() => expect(alerts()).toContain("Negative values are not allowed for Age Range"));
      });

      it("accepts the documented formats", async () => {
        await mount();
        for (const value of ["60", ">=60", "<50", "[50-80]", "]50-80["]) {
          await user.clear(field("Age Range"));
          await user.type(field("Age Range"), value.replace(/\[/g, "[["));
          await submit();
          await waitFor(() => expect(alerts().some((a) => a?.startsWith("Invalid expression"))).toBe(false));
        }
      });
    });

    describe("year range", () => {
      it("requires the to year to be on or after the from year", async () => {
        await mount();
        await adapter.driver.chooseYear(harness!, "year", "from", "2020");
        await adapter.driver.chooseYear(harness!, "year", "to", "2010");
        await submit();
        await waitFor(() => expect(alerts()).toContain("To year must be greater than or equal to from year"));
        expect(adapter.driver.yearControl(harness!, "year", "to").getAttribute("aria-invalid")).toBe("true");
      });

      it("re-checks the to year when the from year changes", async () => {
        await mount();
        await adapter.driver.chooseYear(harness!, "year", "from", "2020");
        await adapter.driver.chooseYear(harness!, "year", "to", "2010");
        await submit();
        await waitFor(() => expect(alerts()).toContain("To year must be greater than or equal to from year"));
        await adapter.driver.chooseYear(harness!, "year", "from", "2005");
        await waitFor(() => expect(alerts()).not.toContain("To year must be greater than or equal to from year"));
      });

      it("asks for the missing side when only one year is chosen", async () => {
        await mount();
        await adapter.driver.chooseYear(harness!, "year", "from", "2010");
        await submit();
        await waitFor(() => expect(alerts()).toContain("To year is required"));
      });

      it("clears a chosen year with the blank first choice", async () => {
        await mount();
        await adapter.driver.chooseYear(harness!, "year", "from", "2010");
        await adapter.driver.chooseYear(harness!, "year", "to", "2020");
        await adapter.driver.chooseYear(harness!, "year", "from", "From year");
        await submit();
        await waitFor(() => expect(alerts()).toContain("From year is required"));
      });
    });

    describe("group limits", () => {
      it("disables the remaining field once the group limit is reached, and says why", async () => {
        await mount();
        await user.type(field("Height"), "180");
        await user.type(field("Weight"), "80");
        const bmi = field("BMI");
        await waitFor(() => expect(bmi.disabled).toBe(true));
        const help = harness!.container.querySelector(`#${bmi.getAttribute("aria-describedby")?.split(" ").pop()}`)!;
        expect(help.getAttribute("role")).toBe("tooltip");
        expect(help.textContent).toBe(
          "Only 2 of the three fields(Height, Weight, BMI) can be filled in at the same time.",
        );
      });

      it("waits for submit before reporting an older form that is over the limit", async () => {
        await mount({ formData: { height: "180", weight: "80", bmi: "24" } });
        expect(alerts()).toEqual([]);
        await submit();
        await waitFor(() => expect(alerts()).toContain("Enter up to 2 of Height, Weight, and BMI."));
      });

      it("enables the field again when another field in the group is cleared", async () => {
        await mount();
        await user.type(field("Height"), "180");
        await user.type(field("Weight"), "80");
        await waitFor(() => expect(field("BMI").disabled).toBe(true));
        await user.clear(field("Weight"));
        await waitFor(() => expect(field("BMI").disabled).toBe(false));
      });
    });

    describe("typeahead", () => {
      it("loads the options up front and lists them on focus", async () => {
        await mount();
        await waitFor(() =>
          expect(scenarioMocks.fetchAttributeValues).toHaveBeenCalledWith(
            GENDER_PATH,
            expect.anything(),
            DATASET_ID,
            "",
          ),
        );
        await user.click(field("Gender"));
        const listbox = await page().findByRole("listbox");
        expect(
          within(listbox)
            .getAllByRole("option")
            .map((o) => o.textContent),
        ).toEqual(["Female (8532)", "Male (8507)"]);
      });

      it("waits for typing to pause before searching", async () => {
        await mount();
        await waitFor(() => expect(field("Gender").placeholder).toBe("Search Gender"));
        await user.type(field("Gender"), "Fe");
        await waitFor(() =>
          expect(scenarioMocks.fetchAttributeValues).toHaveBeenCalledWith(
            GENDER_PATH,
            expect.anything(),
            DATASET_ID,
            "Fe",
          ),
        );
        const queries = scenarioMocks.fetchAttributeValues.mock.calls
          .filter((c) => c[0] === GENDER_PATH)
          .map((c) => c[3]);
        expect(queries).not.toContain("F");
      });

      it("can be used with the keyboard", async () => {
        await mount();
        await waitFor(() => expect(field("Gender").placeholder).toBe("Search Gender"));
        await user.click(field("Gender"));
        await page().findByRole("listbox");
        await user.keyboard("{ArrowDown}{Enter}");
        await waitFor(() => expect(field("Gender").value).toBe("Female (8532)"));
        expect(page().queryByRole("listbox")).toBeNull();
      });

      it("closes the list with Escape", async () => {
        await mount();
        await waitFor(() => expect(field("Gender").placeholder).toBe("Search Gender"));
        await user.click(field("Gender"));
        await page().findByRole("listbox");
        await user.keyboard("{Escape}");
        await waitFor(() => expect(page().queryByRole("listbox")).toBeNull());
      });

      it("rejects typed text that was not picked from the list, for strict fields", async () => {
        await mount();
        await waitFor(() => expect(field("Gender").placeholder).toBe("Search Gender"));
        await user.type(field("Gender"), "Fem");
        await submit();
        await waitFor(() => expect(alerts()).toContain("Please select a Gender from the dropdown"));
      });

      it("accepts free text in free-text fields and offers to exclude descendants", async () => {
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        expect(view().queryByLabelText("Exclude descendants")).toBeNull();
        await user.type(field("Condition 1"), "Diabetes");
        const exclude = (await view().findByLabelText("Exclude descendants")) as HTMLInputElement;
        expect(exclude.checked).toBe(false);
        await submit();
        await waitFor(() => expect(alerts()).not.toContain("Condition 1 is required"));
      });

      it("searches the configured attribute for each field", async () => {
        await mount();
        await waitFor(() =>
          expect(scenarioMocks.fetchAttributeValues).toHaveBeenCalledWith(
            CONDITION_PATH,
            expect.anything(),
            DATASET_ID,
            "",
          ),
        );
      });
    });

    describe("submit", () => {
      it("opens the dashboard with the entered values", async () => {
        const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        await fillValidForm();
        await submit();
        await waitFor(() => expect(payloadSpy).toHaveBeenCalledTimes(1));
        const [, formData, , datasetId, , , , wizardId, displayValues] = payloadSpy.mock.calls[0];
        expect(formData).toMatchObject({
          age: ">=60",
          year_from: "2010",
          year_to: "2020",
          condition1: "Diabetes",
          condition1_excludeDescendants: false,
        });
        expect(datasetId).toBe(DATASET_ID);
        expect(wizardId).toBe("calculate-incidence");
        expect(displayValues).toMatchObject({ condition1: "Diabetes" });
        // One shared file for every adapter: the Vue form must send exactly what React sends.
        await expect(JSON.stringify(payloadSpy.mock.results[0].value, null, 2)).toMatchFileSnapshot(
          "./__snapshots__/stepForm.dashboard-payload.json",
        );
        expect(harness!.state().formData).toMatchObject({ age: ">=60", condition1: "Diabetes" });
        expect(await page().findByRole("dialog")).toBeTruthy();
      });

      it("submits exactly the same form data, including empty and group-limited fields", async () => {
        const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        await fillValidForm();
        await user.type(field("Height"), "180");
        await user.type(field("Weight"), "80");
        await waitFor(() => expect(field("BMI").disabled).toBe(true));
        await submit();
        await waitFor(() => expect(payloadSpy).toHaveBeenCalledTimes(1));
        const [, formData, , , , , , , displayValues] = payloadSpy.mock.calls[0];
        // Keys sorted so the snapshot does not depend on registration order.
        const sorted = Object.fromEntries(
          Object.entries(formData as Record<string, unknown>)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, value]) => [key, value === undefined ? "<undefined>" : value]),
        );
        await expect(JSON.stringify({ formData: sorted, displayValues }, null, 2)).toMatchFileSnapshot(
          "./__snapshots__/stepForm.submitted-form-data.json",
        );
      });

      it("does not submit when Enter is pressed in a field", async () => {
        const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
        await mount();
        await user.type(field("Age Range"), "abc{Enter}");
        expect(alerts()).toEqual([]);
        expect(payloadSpy).not.toHaveBeenCalled();
      });

      it("cancels Enter in fields but not on buttons", async () => {
        await mount();
        const enter = (target: Element) => {
          const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
          target.dispatchEvent(event);
          return event.defaultPrevented;
        };
        expect(enter(field("Age Range"))).toBe(true);
        expect(enter(view().getByRole("button", { name: "Back" }))).toBe(false);
      });

      it("submits the exclude-descendants choice", async () => {
        const payloadSpy = vi.spyOn(deepLinks, "buildWizardSubmitPayload");
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        await fillValidForm();
        await user.click(await view().findByLabelText("Exclude descendants"));
        await submit();
        await waitFor(() => expect(payloadSpy).toHaveBeenCalledTimes(1));
        expect(payloadSpy.mock.calls[0][1]).toMatchObject({ condition1_excludeDescendants: true });
      });

      it("shows values that were entered before", async () => {
        await mount({ formData: { age: ">=18", height: "170" } });
        expect(field("Age Range").value).toBe(">=18");
        expect(field("Height").value).toBe("170");
      });
    });

    describe("markup", () => {
      // The form's full markup: elements, attributes and CSS module classes.
      // First recorded from the React form (#3678), then updated once for the
      // project#131 field restyle. A change here is a design change.
      const formMarkup = () => markup(view().getByRole("form"));

      it("renders the form when first shown", async () => {
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        await expect(formMarkup()).toMatchFileSnapshot("./__snapshots__/stepForm.initial.html");
      });

      it("renders the errors after an empty submit", async () => {
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        await submit();
        await waitFor(() => expect(alerts().length).toBeGreaterThan(0));
        await expect(formMarkup()).toMatchFileSnapshot("./__snapshots__/stepForm.errors.html");
      });

      it("renders the filled form, with the group limit and exclude-descendants option", async () => {
        await mount();
        await waitFor(() => expect(field("Condition 1").placeholder).toBe("Search Condition 1"));
        await fillValidForm();
        await user.type(field("Height"), "180");
        await user.type(field("Weight"), "80");
        await waitFor(() => expect(field("BMI").disabled).toBe(true));
        await user.click(document.body);
        await expect(formMarkup()).toMatchFileSnapshot("./__snapshots__/stepForm.filled.html");
      });
    });

    describe("back", () => {
      it.each(["Back", "Back to wizard selection"])('"%s" returns to the wizard list in Atlas', async (name) => {
        await mount();
        await user.click(view().getByRole("button", { name }));
        await waitFor(() => expect(harness!.state()).toMatchObject({ currentStepIndex: -1, selectedWizardId: null }));
      });
    });
  });
}
