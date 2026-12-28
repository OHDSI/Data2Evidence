import type { InjectionKey, Ref } from "vue";
import type { ConfigMeta } from "../config/cdwConfig";
import type { WizardForm } from "../composables/useWizardForm";
import type { TypeaheadState } from "./TypeaheadField.vue";

export interface WizardFormContext {
  form: WizardForm;
  configMeta: Readonly<Ref<ConfigMeta | null>>;
  datasetId: () => string | undefined;
  initialFormData: Readonly<Record<string, unknown>>;
  groupErrors: Readonly<Ref<Record<string, string>>>;
  setTypeaheadState(fieldId: string, state: TypeaheadState): void;
  setDisplayValue(fieldId: string, displayValue: string | null): void;
}

export const wizardFormContextKey: InjectionKey<WizardFormContext> = Symbol("wizardFormContext");

export const getGroupElementId = (groupId: string) => `wizard-group-${groupId}`;
export const getGroupErrorId = (groupId: string) => `${getGroupElementId(groupId)}-error`;
export const getFieldErrorId = (fieldId: string) => `${fieldId}-error`;
export const joinIds = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;
