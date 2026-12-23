export interface D2eSideMenuItem {
  value: string;
  label: string;
  // mdi icon name, painted in the item's text colour.
  icon?: string;
}

export interface D2eSideMenuSection {
  label?: string;
  items: D2eSideMenuItem[];
}

export const SIDE_MENU_ICON_SIZE = 16;
