import { describe, expect, it } from 'vitest';
import { HOST_DIALOG_Z_INDEX, pluginVuetifyDefaults } from './vuetifyDefaults';

describe('pluginVuetifyDefaults', () => {
  it('paints menus and tooltips above a host dialog', () => {
    const defaults = pluginVuetifyDefaults({});
    expect(defaults.VMenu.zIndex).toBeGreaterThan(HOST_DIALOG_Z_INDEX);
    expect(defaults.VTooltip.zIndex).toBeGreaterThan(HOST_DIALOG_Z_INDEX);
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
