import { describe, expect, it } from 'vitest';
import { DIALOG_LAYER_Z_INDEX, pluginVuetifyDefaults } from './vuetifyDefaults';

describe('pluginVuetifyDefaults', () => {
  it('puts menus and tooltips on the host dialog layer', () => {
    const defaults = pluginVuetifyDefaults({});
    expect(defaults.VMenu.zIndex).toBe(DIALOG_LAYER_Z_INDEX);
    expect(defaults.VTooltip.zIndex).toBe(DIALOG_LAYER_Z_INDEX);
  });

  it('keeps the host defaults, including other VMenu settings', () => {
    const shared = {
      VBtn: { variant: 'flat' },
      VMenu: { location: 'bottom' },
    };
    const defaults = pluginVuetifyDefaults(shared);
    expect(defaults.VBtn).toEqual({ variant: 'flat' });
    expect(defaults.VMenu.location).toBe('bottom');
    expect(shared.VMenu).toEqual({ location: 'bottom' });
  });
});
