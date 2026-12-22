/** A button with what can be done with one thing behind it. */

import type { ComponentProps } from "react";
import type { Action } from "./action-menu.tsx";
import type { MenuProps } from "./menu.tsx";
import { OnDemandMenu } from "./on-demand-menu.tsx";

const loadMenu = async () => (await import("./action-menu.tsx")).ActionMenu;

export interface ActionsProps
  extends Pick<ComponentProps<"button">, "children" | "className" | "id"> {
  readonly align?: NonNullable<MenuProps["align"]>;
  /** What does not hold now may be left in as `false`. */
  readonly of: readonly (Action | false)[];
  /** What the menu is about; the three dots are named by it too. */
  readonly label: string;
}

/** The three dots, unless it is given words of its own. */
export function Actions(
  { align = "end", children, label, of, ...look }: ActionsProps,
) {
  return (
    <OnDemandMenu
      {...look}
      {...(children === undefined ? { "aria-label": label } : { children })}
      load={loadMenu}
      menu={{ actions: of.filter((action) => action !== false), align, label }}
      opens="menu"
    />
  );
}
