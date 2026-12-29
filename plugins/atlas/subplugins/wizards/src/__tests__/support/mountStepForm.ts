import { flushPromises, mount } from "@vue/test-utils";
import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { createPinia, setActivePinia } from "pinia";
import { createVuetify } from "vuetify";
import { expect } from "vitest";
import StepForm from "../../components/StepForm.vue";
import { usePortalPropsStore } from "../../stores/portalProps";
import { useWizardStore } from "../../stores/wizard";
import type { PortalProps } from "../../types/portal";
import type { WizardDefinition } from "../../types/wizard";
import { DATASET_ID, incidenceWizard } from "./wizardFixtures";
import { wizardMocks } from "./wizardMocks";

export const ATLAS_PROPS = { isAtlas: true, datasetId: DATASET_ID, username: "admin", getToken: async () => "token" };

export interface StepFormMountOptions {
  wizard?: WizardDefinition | null;
  formData?: Record<string, unknown>;
  portalProps?: Partial<PortalProps>;
}

export interface MountedStepForm {
  container: HTMLElement;
  state(): { currentStepIndex: number; selectedWizardId: string | null; formData: Record<string, unknown> };
  unmount(): void;
}

export async function mountStepForm(options: StepFormMountOptions = {}): Promise<MountedStepForm> {
  const wizard = options.wizard === undefined ? incidenceWizard : options.wizard;
  const pinia = createPinia();
  setActivePinia(pinia);
  usePortalPropsStore().applyProps((options.portalProps ?? ATLAS_PROPS) as PortalProps);
  const store = useWizardStore();
  if (wizard) {
    wizardMocks.getWizardById.mockResolvedValue(wizard);
    await store.selectWizard(wizard.id);
    if (options.formData) store.updateFormData(options.formData);
  }
  const wrapper = mount(StepForm, { global: { plugins: [pinia, createVuetify()] }, attachTo: document.body });
  await flushPromises();
  return {
    container: wrapper.element.parentElement as HTMLElement,
    state: () => ({
      currentStepIndex: store.currentStepIndex,
      selectedWizardId: store.selectedWizardId,
      formData: store.formData,
    }),
    unmount: () => {
      wrapper.unmount();
      document.body.innerHTML = "";
    },
  };
}

export const labelOf = (label: string) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\*)?$`);

export const field = (form: MountedStepForm, label: string) =>
  within(form.container).getByLabelText(labelOf(label)) as HTMLInputElement;

export const alerts = (form: MountedStepForm) =>
  within(form.container)
    .queryAllByRole("alert")
    .map((el) => el.textContent?.trim());

export const yearControl = (form: MountedStepForm, fieldId: string, part: "from" | "to") =>
  form.container.querySelector<HTMLElement>(`#${fieldId}_${part}`)!;

export async function chooseYear(form: MountedStepForm, fieldId: string, part: "from" | "to", year: string) {
  await userEvent.click(yearControl(form, fieldId, part));
  const lists = await screen.findAllByRole("listbox");
  await userEvent.click(within(lists[lists.length - 1]).getByRole("option", { name: year }));
  await waitFor(() => expect(screen.queryAllByRole("listbox")).toHaveLength(0));
}

export async function submit(form: MountedStepForm) {
  await userEvent.click(within(form.container).getByRole("button", { name: "Generate" }));
}

export async function fillValidForm(form: MountedStepForm) {
  await userEvent.type(field(form, "Age Range"), ">=60");
  await chooseYear(form, "year", "from", "2010");
  await chooseYear(form, "year", "to", "2020");
  await userEvent.type(field(form, "Condition 1"), "Diabetes");
}

export const waitForTypeaheads = (form: MountedStepForm) =>
  waitFor(() => expect(field(form, "Condition 1").placeholder).toBe("Search Condition 1"));
