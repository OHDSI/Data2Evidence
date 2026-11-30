export type VuetifyDefaults = Record<string, Record<string, unknown>>;

// Vuetify's default VDialog zIndex, used by the host dialog that embeds this
// parcel. The parcel bundles its own Vuetify, so its overlays do not join the
// host's overlay stack and must out-rank the host dialog explicitly.
export const HOST_DIALOG_Z_INDEX = 2400;
const PLUGIN_OVERLAY_Z_INDEX = HOST_DIALOG_Z_INDEX + 100;

export function pluginVuetifyDefaults(shared: VuetifyDefaults): VuetifyDefaults {
  return {
    ...shared,
    VMenu: { ...shared.VMenu, zIndex: PLUGIN_OVERLAY_Z_INDEX },
    VTooltip: { ...shared.VTooltip, zIndex: PLUGIN_OVERLAY_Z_INDEX },
  };
}
