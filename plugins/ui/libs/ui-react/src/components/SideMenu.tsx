import type { ReactNode } from "react";
import clsx from "clsx";
import "./SideMenu.scss";

export interface SideMenuItem {
  value: string;
  label: ReactNode;
  /** 16px icon, painted in the item's text colour. */
  icon?: ReactNode;
}

export interface SideMenuSection {
  /** Uppercase section label (Figma Nav Subheader), e.g. "Account". */
  label?: ReactNode;
  items: SideMenuItem[];
}

export interface SideMenuProps {
  /** Header row above the sections (Figma Nav Item), e.g. "My account". */
  title?: ReactNode;
  sections: SideMenuSection[];
  /** Value of the selected item. */
  value?: string;
  onSelect?: (value: string) => void;
  /** Pinned below the sections, e.g. a portal-switch button. */
  footer?: ReactNode;
  "aria-label"?: string;
  className?: string;
}

// Section sidebar for settings-style pages (Figma "Menu | Settings"): a title
// row, uppercase section labels and selectable icon + label items.
export function SideMenu({
  title,
  sections,
  value,
  onSelect,
  footer,
  "aria-label": ariaLabel,
  className,
}: SideMenuProps) {
  return (
    <nav className={clsx("d2e-side-menu", className)} aria-label={ariaLabel}>
      {title != null && <div className="d2e-side-menu__title">{title}</div>}
      <div className="d2e-side-menu__sections">
        {sections.map((section, index) => (
          <div className="d2e-side-menu__section" key={index}>
            {section.label != null && <div className="d2e-side-menu__label">{section.label}</div>}
            <ul className="d2e-side-menu__list">
              {section.items.map((item) => {
                const selected = item.value === value;
                return (
                  <li className="d2e-side-menu__row" key={item.value}>
                    <button
                      type="button"
                      className={clsx("d2e-side-menu__item", selected && "d2e-side-menu__item--selected")}
                      aria-current={selected ? "page" : undefined}
                      onClick={() => onSelect?.(item.value)}
                    >
                      {item.icon != null && <span className="d2e-side-menu__icon">{item.icon}</span>}
                      <span className="d2e-side-menu__text">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {footer != null && <div className="d2e-side-menu__footer">{footer}</div>}
    </nav>
  );
}

export default SideMenu;
