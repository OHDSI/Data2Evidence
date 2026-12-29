import { mount, type VueWrapper } from "@vue/test-utils";
import { waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TypeaheadField from "../TypeaheadField.vue";
import type { ConfigMeta } from "../../config/cdwConfig";

const mocks = vi.hoisted(() => ({ fetchAttributeValues: vi.fn() }));

vi.mock("../../config/cdwConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../config/cdwConfig")>()),
  fetchAttributeValues: mocks.fetchAttributeValues,
}));

const PATH = "patient.attributes.Gender_concept_name";
const META: ConfigMeta = { configId: "config-1", configVersion: "1" };
const VALUES = [
  { label: "Female", value: "8532" },
  { label: "Male", value: "8507" },
];

describe("TypeaheadField.vue", () => {
  let wrapper: VueWrapper | undefined;
  const user = userEvent.setup();

  const mountField = (props: Record<string, unknown> = {}, errorHandler?: (error: unknown) => void) => {
    wrapper = mount(TypeaheadField, {
      props: { fieldId: "gender", label: "Gender", configPath: PATH, configMeta: META, datasetId: "ds-1", ...props },
      attachTo: document.body,
      global: { config: { errorHandler } },
    });
    return wrapper;
  };
  const input = () => document.getElementById("gender") as HTMLInputElement;
  const listbox = () => within(document.body).queryByRole("listbox");
  const optionTexts = () =>
    within(listbox()!)
      .getAllByRole("option")
      .map((o) => o.textContent?.trim());
  const lastEmitted = (event: string) => wrapper!.emitted(event)?.at(-1);
  const queries = () => mocks.fetchAttributeValues.mock.calls.map((call) => call[3]);

  beforeEach(() => {
    mocks.fetchAttributeValues
      .mockReset()
      .mockImplementation(async (_p, _m, _d, query = "") =>
        VALUES.filter((v) => v.label.toLowerCase().includes(String(query).toLowerCase())),
      );
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
  });

  it("loads the options once at mount, for the configured attribute", async () => {
    mountField();
    await waitFor(() => expect(mocks.fetchAttributeValues).toHaveBeenCalledWith(PATH, META, "ds-1", ""));
    expect(mocks.fetchAttributeValues).toHaveBeenCalledTimes(1);
  });

  it('shows "Search <label>" unless a placeholder is given', () => {
    mountField();
    expect(input().placeholder).toBe("Search Gender");
    wrapper!.unmount();
    mountField({ placeholder: "Pick one" });
    expect(input().placeholder).toBe("Pick one");
  });

  it("lists the options on focus without fetching the same query again", async () => {
    mountField();
    await user.click(input());
    await waitFor(() => expect(optionTexts()).toEqual(["Female (8532)", "Male (8507)"]));
    expect(mocks.fetchAttributeValues).toHaveBeenCalledTimes(1);
    expect(input().getAttribute("aria-expanded")).toBe("true");
  });

  it("searches once typing pauses for 300 ms", async () => {
    vi.useFakeTimers();
    try {
      mountField();
      input().focus();
      const typing = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await typing.type(input(), "Fe");
      expect(queries()).not.toContain("F");
      expect(queries()).not.toContain("Fe");
      await vi.advanceTimersByTimeAsync(299);
      expect(queries()).not.toContain("Fe");
      await vi.advanceTimersByTimeAsync(1);
      expect(queries()).toContain("Fe");
      expect(queries()).not.toContain("F");
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves the highlight with the arrow keys while focus stays in the input, and picks with Enter", async () => {
    mountField();
    await user.click(input());
    await waitFor(() => expect(optionTexts()).toHaveLength(2));
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(document.activeElement).toBe(input());
    expect(input().getAttribute("aria-activedescendant")).toBe("gender-option-1");
    await user.keyboard("{ArrowUp}{Enter}");
    expect(input().value).toBe("Female (8532)");
    expect(listbox()).toBeNull();
    expect(lastEmitted("update:modelValue")).toEqual(["8532"]);
    expect(lastEmitted("update:displayValue")).toEqual(["Female"]);
    expect(lastEmitted("update:state")).toEqual([{ inputText: "Female (8532)", hasSelection: true }]);
  });

  it("ignores Enter when nothing matches", async () => {
    const errorHandler = vi.fn();
    mountField({ allowFreeText: true }, errorHandler);
    await user.click(input());
    await user.type(input(), "zzz");
    await waitFor(() => expect(listbox()!.textContent).toContain("No results"));
    await user.keyboard("{ArrowUp}{Enter}");
    expect(errorHandler).not.toHaveBeenCalled();
    expect(input().value).toBe("zzz");
    expect(lastEmitted("update:modelValue")).toEqual(["zzz"]);
  });

  it.each([
    ["nothing matches", "zzz", "No results"],
    ["other options match", "male", "Male (8507)"],
  ])("drops a highlight made before the results arrive when %s", async (_case, text, shown) => {
    const errorHandler = vi.fn();
    mountField({ allowFreeText: true }, errorHandler);
    await user.click(input());
    await waitFor(() => expect(optionTexts()).toHaveLength(2));
    await user.type(input(), text);
    await user.keyboard("{ArrowDown}");
    expect(input().getAttribute("aria-activedescendant")).toBe("gender-option-0");
    await waitFor(() => expect(queries()).toContain(text));
    await waitFor(() => expect(listbox()!.textContent).toContain(shown));
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    await user.keyboard("{Enter}");
    expect(errorHandler).not.toHaveBeenCalled();
    expect(input().value).toBe(text);
    expect(lastEmitted("update:modelValue")).toEqual([text]);
  });

  describe("reports the new input state before the new value, so the form validates against it", () => {
    const mountTracking = () => {
      const seen: string[] = [];
      mountField({
        "onUpdate:state": () => seen.push("state"),
        "onUpdate:modelValue": () => seen.push("value"),
      });
      seen.length = 0;
      return seen;
    };

    it("when typing", async () => {
      const seen = mountTracking();
      await user.type(input(), "x");
      expect(seen).toEqual(["state", "value"]);
    });

    it("when picking an option", async () => {
      const seen = mountTracking();
      await user.click(input());
      await waitFor(() => expect(optionTexts()).toHaveLength(2));
      await user.click(within(listbox()!).getByRole("option", { name: "Male (8507)" }));
      expect(seen).toEqual(["state", "value"]);
    });
  });

  it("picks an option with the mouse", async () => {
    mountField();
    await user.click(input());
    await waitFor(() => expect(optionTexts()).toHaveLength(2));
    await user.click(within(listbox()!).getByRole("option", { name: "Male (8507)" }));
    expect(input().value).toBe("Male (8507)");
    expect(lastEmitted("update:modelValue")).toEqual(["8507"]);
  });

  it("clears the value while typing in a strict field", async () => {
    mountField({ defaultValue: "Female (8532)" });
    expect(lastEmitted("update:state")).toEqual([{ inputText: "Female (8532)", hasSelection: true }]);
    await user.type(input(), "x");
    expect(lastEmitted("update:modelValue")).toEqual([""]);
    expect(lastEmitted("update:displayValue")).toEqual([null]);
    expect(lastEmitted("update:state")).toEqual([{ inputText: "Female (8532)x", hasSelection: false }]);
  });

  it("uses the typed text as the value in a free-text field", async () => {
    mountField({ allowFreeText: true });
    await user.type(input(), "Diabetes");
    expect(lastEmitted("update:modelValue")).toEqual(["Diabetes"]);
    expect(lastEmitted("update:displayValue")).toEqual(["Diabetes"]);
    await user.clear(input());
    expect(lastEmitted("update:displayValue")).toEqual([null]);
  });

  it("closes with Escape and when clicking outside", async () => {
    mountField();
    await user.click(input());
    await waitFor(() => expect(listbox()).not.toBeNull());
    await user.keyboard("{Escape}");
    expect(listbox()).toBeNull();
    input().blur();
    await user.click(input());
    await waitFor(() => expect(listbox()).not.toBeNull());
    await user.click(document.body);
    expect(listbox()).toBeNull();
  });

  it('shows "Loading..." while searching and "No results" when nothing matches', async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.fetchAttributeValues.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    mountField();
    await user.click(input());
    await waitFor(() => expect(listbox()?.textContent).toContain("Loading..."));
    finish([]);
    await waitFor(() => expect(listbox()?.textContent).toContain("No results"));
  });

  it("shows no options when the search fails", async () => {
    mocks.fetchAttributeValues.mockRejectedValue(new Error("network"));
    mountField();
    await user.click(input());
    await waitFor(() => expect(listbox()?.textContent).toContain("No results"));
  });

  it("marks the input invalid and links its description", () => {
    mountField({ invalid: true, describedBy: "gender-error" });
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(input().getAttribute("aria-describedby")).toBe("gender-error");
  });

  it("stops listening and searching after unmount", async () => {
    vi.useFakeTimers();
    try {
      const removeSpy = vi.spyOn(document, "removeEventListener");
      mountField();
      input().focus();
      const typing = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await typing.type(input(), "Fe");
      wrapper!.unmount();
      wrapper = undefined;
      await vi.advanceTimersByTimeAsync(1000);
      expect(queries()).not.toContain("Fe");
      expect(removeSpy).toHaveBeenCalledWith("mousedown", expect.any(Function));
    } finally {
      vi.useRealTimers();
    }
  });

  it("can be focused by the form", () => {
    mountField();
    (wrapper!.vm as unknown as { focus: () => void }).focus();
    expect(document.activeElement).toBe(input());
  });
});
