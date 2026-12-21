import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useWizardForm, type FieldRule } from "../useWizardForm";

const ageRule: FieldRule = {
  required: "Age is required",
  validate: (value) => (value === "abc" ? "Invalid expression" : true),
};

const setup = (rules: Record<string, FieldRule> = { age: ageRule }, defaultValues = { age: "" }) =>
  useWizardForm({ defaultValues, rules: () => rules });

describe("useWizardForm", () => {
  it("starts from the default values", () => {
    const form = setup({}, { age: ">=18", height: "" });
    expect(form.getValues()).toEqual({ age: ">=18", height: "" });
    expect(form.values.age).toBe(">=18");
  });

  it("does not validate before the first submit", () => {
    const form = setup();
    form.setValue("age", "abc");
    expect(form.errors).toEqual({});
    expect(form.isSubmitted.value).toBe(false);
  });

  it("checks required first and only then the validate rule", async () => {
    const validate = vi.fn(() => true as const);
    const form = setup({ age: { required: "Age is required", validate } });
    await form.handleSubmit(() => {})();
    expect(form.errors).toEqual({ age: "Age is required" });
    expect(validate).not.toHaveBeenCalled();
  });

  it("treats undefined, null, empty text and false as empty for required", async () => {
    for (const empty of [undefined, null, "", false]) {
      const form = setup({ field: { required: "Required" } }, { field: empty } as never);
      await form.handleSubmit(() => {})();
      expect(form.errors.field).toBe("Required");
    }
    const filled = setup({ field: { required: "Required" } }, { field: 0 } as never);
    await filled.handleSubmit(() => {})();
    expect(filled.errors.field).toBeUndefined();
  });

  it("calls onInvalid with the errors and values when something is invalid", async () => {
    const onValid = vi.fn();
    const onInvalid = vi.fn();
    const form = setup();
    form.setValue("age", "abc");
    await form.handleSubmit(onValid, onInvalid)();
    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith({ age: "Invalid expression" }, { age: "abc" });
  });

  it("calls onValid with a copy of the values when everything is valid", async () => {
    const onValid = vi.fn();
    const form = setup({ age: ageRule }, { age: ">=60", untouched: "" } as never);
    await form.handleSubmit(onValid)();
    expect(onValid).toHaveBeenCalledWith({ age: ">=60", untouched: "" });
    const submitted = onValid.mock.calls[0][0];
    form.setValue("age", "60");
    expect(submitted.age).toBe(">=60");
  });

  it("prevents the browser's form submit", async () => {
    const event = new Event("submit", { cancelable: true });
    await setup().handleSubmit(() => {})(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("re-validates a field on every change after the first submit", async () => {
    const form = setup();
    await form.handleSubmit(() => {})();
    expect(form.errors.age).toBe("Age is required");
    form.setValue("age", "abc");
    expect(form.errors.age).toBe("Invalid expression");
    form.setValue("age", ">=60");
    expect(form.errors.age).toBeUndefined();
  });

  it("only re-validates the changed field and its deps", async () => {
    const rules: Record<string, FieldRule> = {
      from: { validate: (v, values) => (Number(v) > Number(values.to) ? "order" : true), deps: ["to"] },
      to: { validate: (v, values) => (Number(values.from) > Number(v) ? "order" : true), deps: ["from"] },
      other: { required: "Other is required" },
    };
    const form = setup(rules, { from: "2020", to: "2010", other: "" } as never);
    await form.handleSubmit(() => {})();
    expect(form.errors).toEqual({ from: "order", to: "order", other: "Other is required" });
    form.setValue("from", "2005");
    expect(form.errors).toEqual({ other: "Other is required" });
  });

  it("keeps values of fields without a rule and submits them", async () => {
    const onValid = vi.fn();
    const form = setup({}, { bmi: "", condition1_excludeDescendants: false } as never);
    await form.handleSubmit(onValid)();
    expect(onValid).toHaveBeenCalledWith({ bmi: "", condition1_excludeDescendants: false });
  });

  it("follows the rules getter, dropping errors of fields that are no longer rendered", async () => {
    const rendered = ref(true);
    const form = useWizardForm({
      defaultValues: { age: "" },
      rules: () => (rendered.value ? { age: ageRule } : {}),
    });
    await form.handleSubmit(() => {})();
    expect(form.errors.age).toBe("Age is required");
    rendered.value = false;
    await form.handleSubmit(() => {})();
    expect(form.errors).toEqual({});
  });

  it("re-validates on touch after submit, for rules that read state outside the value", async () => {
    let picked = false;
    const form = setup({ gender: { validate: () => (picked ? true : "Pick one") } }, { gender: "" } as never);
    form.touch("gender");
    expect(form.errors).toEqual({});
    await form.handleSubmit(() => {})();
    expect(form.errors.gender).toBe("Pick one");
    picked = true;
    form.touch("gender");
    expect(form.errors.gender).toBeUndefined();
  });

  it("focuses a bound element and forgets it when it goes away", () => {
    const form = setup();
    const element = { focus: vi.fn() };
    const bind = form.bindElement("age");
    bind(element);
    form.focus("age");
    expect(element.focus).toHaveBeenCalledTimes(1);
    bind(null);
    form.focus("age");
    expect(element.focus).toHaveBeenCalledTimes(1);
    expect(() => form.focus("unknown")).not.toThrow();
  });

  it("does not let callers change state through the returned values and errors", () => {
    const form = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (form.values as Record<string, unknown>).age = "x";
    expect(form.values.age).toBe("");
    warn.mockRestore();
  });
});
