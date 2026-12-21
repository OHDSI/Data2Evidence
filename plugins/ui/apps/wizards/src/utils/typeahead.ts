export interface TypeaheadOption {
  label: string;
  value: string;
}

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

export function formatTypeaheadOption(option: TypeaheadOption): string {
  return option.label !== option.value ? `${option.label} (${option.value})` : option.label;
}

export interface TypeaheadValidationInput {
  label: string;
  required: boolean;
  allowFreeText: boolean;
  value: unknown;
  inputText: string;
  hasSelection: boolean;
}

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
