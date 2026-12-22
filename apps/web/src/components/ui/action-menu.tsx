/** Draws the menu of `Actions`, which loads it when one is first opened. */

import { Fragment } from "react";
import { Menu, MenuItem, MenuLine, type MenuProps } from "./menu.tsx";
import type { MenuPart } from "./on-demand-menu.tsx";

/** One thing that can be done, or somewhere to go. */
export interface Action {
  readonly disabled?: boolean;
  readonly href?: string;
  readonly icon?: string;
  /** Begins a group of its own. */
  readonly line?: boolean;
  readonly name: string;
  readonly onSelect?: () => void;
  readonly tone?: "danger";
}

export function ActionMenu(
  { actions, ...menu }:
    & MenuPart
    & Pick<MenuProps, "align" | "label">
    & { readonly actions: readonly Action[] },
) {
  return (
    <Menu {...menu}>
      {actions.map(({ line = false, name, ...item }, index) => (
        <Fragment key={name}>
          {line && index > 0 ? <MenuLine /> : null}
          <MenuItem {...item}>{name}</MenuItem>
        </Fragment>
      ))}
    </Menu>
  );
}
