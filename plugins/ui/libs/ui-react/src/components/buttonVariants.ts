export const VARIANT_MAP = {
  primary: { muiVariant: "contained" },
  secondary: { muiVariant: "outlined" },
  danger: { muiVariant: "text" },
  "danger-solid": { muiVariant: "contained" },
  "danger-outlined": { muiVariant: "outlined" },
  positive: { muiVariant: "text" },
  "positive-outlined": { muiVariant: "outlined" },
  ghost: { muiVariant: "text" },
} as const;

export const SIZE_MAP = {
  xs: { height: 20, font: 10, minWidth: 36, icon: 13 },
  sm: { height: 28, font: 12, minWidth: 50, icon: 15 },
  md: { height: 36, font: 14, minWidth: 64, icon: 18 },
  lg: { height: 44, font: 16, minWidth: 78, icon: 21 },
} as const;

export type ButtonVariant = keyof typeof VARIANT_MAP;
export type ButtonSize = keyof typeof SIZE_MAP;
