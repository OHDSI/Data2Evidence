/**
 * A field's label text, `Age Range<span> *</span>`: the floating label inside
 * an outlined field, or the caption above a pair of controls (a year range).
 * A render function, so template formatting cannot add spaces to the text.
 */
import { h, type FunctionalComponent } from "vue";
import styles from "./StepForm.module.css";

interface FieldLabelProps {
  label: string;
  required: boolean;
  /** The control's id. Without it, the text is a caption, not a <label>. */
  for?: string;
}

export const FieldLabel: FunctionalComponent<FieldLabelProps> = (props) => {
  const text = [props.label, props.required ? h("span", { class: styles.requiredAsterisk }, " *") : null];
  return props.for
    ? h("label", { for: props.for, class: styles.floatingLabel }, text)
    : h("span", { class: styles.fieldCaption }, text);
};

FieldLabel.props = { label: { type: String, required: true }, required: Boolean, for: String };
