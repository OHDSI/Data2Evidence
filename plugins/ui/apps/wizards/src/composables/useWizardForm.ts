/**
 * Form state for the wizard form step.
 *
 * It keeps the behaviour of the react-hook-form 7 setup the form used before
 * the Vue port (#3678):
 * - `mode: "onSubmit"`, `reValidateMode: "onChange"`: nothing is validated
 *   before the first submit; after it, a change re-validates that field.
 * - `required` is checked first; `validate` only runs when it passes.
 * - `deps`: re-validating a field also re-validates the fields it names.
 * - `shouldFocusError: false`: the form decides what to focus, via `focus()`.
 * - Values are kept for fields that are not rendered or are disabled, and
 *   submitted as they are.
 *
 * Rules come from a getter so they follow what is rendered: a field without
 * a rule is not validated, like an unregistered react-hook-form field.
 */
import { reactive, readonly, ref } from "vue";

export type FormValues = Record<string, unknown>;

export type FieldValidator = (value: unknown, values: Readonly<FormValues>) => string | true;

export interface FieldRule {
  /** Message when the value is empty; `false` or absent means optional. */
  required?: string | false;
  validate?: FieldValidator;
  /** Fields to re-validate whenever this one is re-validated. */
  deps?: readonly string[];
}

export type FormErrors = Record<string, string>;

export interface UseWizardFormOptions {
  defaultValues: FormValues;
  rules: () => Record<string, FieldRule>;
}

interface Focusable {
  focus(): void;
}

/** react-hook-form's notion of an empty value for `required`. */
function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || value === false;
}

export function useWizardForm({ defaultValues, rules }: UseWizardFormOptions) {
  const values = reactive<FormValues>({ ...defaultValues });
  const errors = reactive<FormErrors>({});
  const isSubmitted = ref(false);
  const elements = new Map<string, Focusable>();

  function validateField(name: string): void {
    const rule = rules()[name];
    let message: string | undefined;
    if (rule) {
      const value = values[name];
      if (rule.required && isEmpty(value)) {
        message = rule.required;
      } else if (rule.validate) {
        const result = rule.validate(value, values);
        if (result !== true) message = result;
      }
    }
    if (message) errors[name] = message;
    else delete errors[name];
  }

  /** Re-validate one field and its deps, as react-hook-form does on change. */
  function revalidate(name: string): void {
    validateField(name);
    for (const dep of rules()[name]?.deps ?? []) validateField(dep);
  }

  function validateAll(): FormErrors {
    const currentRules = rules();
    for (const name of Object.keys(errors)) {
      if (!(name in currentRules)) delete errors[name];
    }
    for (const name of Object.keys(currentRules)) validateField(name);
    return { ...errors };
  }

  /** Set a value; after the first submit this re-validates it, like reValidateMode "onChange". */
  function setValue(name: string, value: unknown): void {
    values[name] = value;
    if (isSubmitted.value) revalidate(name);
  }

  /** Re-validate after something the rule reads (outside the value) changed. No-op before submit. */
  function touch(name: string): void {
    if (isSubmitted.value) revalidate(name);
  }

  /** Template ref callback: `:ref="form.bindElement('age')"`. */
  function bindElement(name: string) {
    return (element: unknown) => {
      if (element && typeof (element as Focusable).focus === "function") {
        elements.set(name, element as Focusable);
      } else {
        elements.delete(name);
      }
    };
  }

  function focus(name: string): void {
    elements.get(name)?.focus();
  }

  function getValues(): FormValues {
    return { ...values };
  }

  function handleSubmit(
    onValid: (data: FormValues) => unknown,
    onInvalid?: (errors: FormErrors, data: FormValues) => unknown,
  ) {
    return async (event?: Event) => {
      event?.preventDefault();
      isSubmitted.value = true;
      const found = validateAll();
      if (Object.keys(found).length > 0) {
        await onInvalid?.(found, getValues());
      } else {
        await onValid(getValues());
      }
    };
  }

  return {
    values: readonly(values),
    errors: readonly(errors),
    isSubmitted: readonly(isSubmitted),
    setValue,
    touch,
    bindElement,
    focus,
    getValues,
    handleSubmit,
  };
}

export type WizardForm = ReturnType<typeof useWizardForm>;
