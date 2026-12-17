/**
 * Typeahead logic without UI: option filtering and sorting, display text,
 * and the validation rule StepForm applies to typeahead fields.
 */

export interface TypeaheadOption {
  label: string;
  value: string;
}

/**
 * Filter and sort options: exact matches first, then starts-with, then contains.
 * Case-insensitive. Returns all options if query is empty.
 */
export function filterAndSort(items: TypeaheadOption[], query: string): TypeaheadOption[] {
  if (!query) return items;
  const q = query.toLowerCase();
  const exact: TypeaheadOption[] = [];
  const startsWith: TypeaheadOption[] = [];
  const contains: TypeaheadOption[] = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    const value = item.value.toLowerCase();
    if (label === q || value === q) exact.push(item);
    else if (label.startsWith(q) || value.startsWith(q)) startsWith.push(item);
    else if (label.includes(q) || value.includes(q)) contains.push(item);
  }
  return [...exact, ...startsWith, ...contains];
}

/** How an option reads in the list and in the input once picked: "Female (8532)". */
export function formatTypeaheadOption(option: TypeaheadOption): string {
  return option.label !== option.value ? `${option.label} (${option.value})` : option.label;
}

export interface TypeaheadValidationInput {
  label: string;
  required: boolean;
  allowFreeText: boolean;
  /** The form value: the picked option's value, or the typed text for free-text fields. */
  value: unknown;
  /** What is in the input box. */
  inputText: string;
  /** Whether the input text came from picking an option. */
  hasSelection: boolean;
}

/**
 * The typeahead's validation rule: free-text fields only need a value when required; strict fields reject
 * text that was typed but not picked from the list.
 */
export function validateTypeahead(input: TypeaheadValidationInput): string | true {
  const { label, required, allowFreeText, value, inputText, hasSelection } = input;
  if (allowFreeText) {
    if (required && !inputText) return `${label} is required`;
    return true;
  }
  if (inputText && !hasSelection) return `Please select a ${label} from the dropdown`;
  if (required && !value && !hasSelection) return `${label} is required`;
  return true;
}
