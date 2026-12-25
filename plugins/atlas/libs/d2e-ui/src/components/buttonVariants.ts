export const VARIANT_MAP = {
  primary: { variant: "flat", color: "primary" },
  secondary: { variant: "outlined", color: "primary" },
  // Figma Functional/Alarm (#D53939); not the
  // Bootstrap red on the theme's `error` key.
  danger: { variant: "flat", color: "feedback-alarm" },
  // Figma Secondary destructive / Secondary positive: tone outline and label.
  "danger-outlined": { variant: "outlined", color: "feedback-alarm" },
  "positive-outlined": { variant: "outlined", color: "feedback-success" },
  ghost: { variant: "text", color: "primary" },
} as const;

export const SIZE_MAP = { sm: "small", md: undefined, lg: "large" } as const;

export const BUTTON_SIZE_SPEC = {
  sm: { height: 28, fontSize: 12 },
  md: { height: 36, fontSize: 14 },
  lg: { height: 44, fontSize: 16 },
} as const;

export type D2eButtonVariant = keyof typeof VARIANT_MAP;
export type D2eButtonSize = keyof typeof SIZE_MAP;
