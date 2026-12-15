export type VuetifyDefaults = Record<string, Record<string, unknown>>;

export const DIALOG_LAYER_Z_INDEX = 2400;

export function pluginVuetifyDefaults(shared: VuetifyDefaults): VuetifyDefaults {
  return {
    ...shared,
    VMenu: { ...shared.VMenu, zIndex: DIALOG_LAYER_Z_INDEX },
    VTooltip: { ...shared.VTooltip, zIndex: DIALOG_LAYER_Z_INDEX },
  };
}
