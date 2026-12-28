import { h, type FunctionalComponent } from "vue";
import styles from "./StepForm.module.css";

interface FieldLabelProps {
  label: string;
  required: boolean;
  for?: string;
}

export const FieldLabel: FunctionalComponent<FieldLabelProps> = (props) => {
  const text = [props.label, props.required ? h("span", { class: styles.requiredAsterisk }, " *") : null];
  return props.for
    ? h("label", { for: props.for, class: styles.floatingLabel }, text)
    : h("span", { class: styles.fieldCaption }, text);
};

FieldLabel.props = { label: { type: String, required: true }, required: Boolean, for: String };
