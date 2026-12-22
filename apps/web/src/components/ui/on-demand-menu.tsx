/**
 * A button whose menu is loaded when it is first pressed, and opens then. What
 * draws a menu is a third of a page's script, and most visits open none.
 */

import {
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  useEffect,
  useRef,
} from "react";
import { Icon } from "@/components/ui/icon.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import { moreIcon } from "../../lib/icons.ts";
import { useOnDemand } from "../../islands/core/on-demand.ts";

/** What a menu is given besides what it is about. */
export interface MenuPart {
  readonly disabled?: boolean;
  /** The button that opens it, which names itself. */
  readonly trigger: ReactElement<Record<string, unknown>>;
}

/** What the menu will say of its button, said until it is here. */
const SAYS = {
  list: { "aria-haspopup": "dialog", role: "combobox" },
  menu: { "aria-haspopup": "menu" },
  panel: { "aria-haspopup": "dialog" },
} as const;

/** The three dots, unless it is given another look and other content. */
export function OnDemandMenu<Props extends MenuPart>(
  {
    children = <Icon path={moreIcon} />,
    className = buttonVariants({ size: "icon", variant: "ghost" }),
    disabled = false,
    load,
    menu,
    opens,
    ...named
  }: Omit<ComponentProps<"button">, "onClick" | "ref" | "type"> & {
    readonly load: () => Promise<ComponentType<Props>>;
    /** What the menu is given. */
    readonly menu: Omit<Props, keyof MenuPart>;
    readonly opens: keyof typeof SAYS;
  },
) {
  const [Menu, ask] = useOnDemand(load);
  const button = useRef<HTMLButtonElement>(null);
  // It is here because the button was pressed, so it opens. The button takes
  // the focus of the one it replaced, for whatever opens next to give back.
  useEffect(() => {
    if (!Menu) return;
    button.current?.focus();
    button.current?.click();
  }, [Menu]);
  const waiting = Menu
    ? {}
    : { ...SAYS[opens], "aria-expanded": false, disabled, onClick: ask };
  const trigger = (
    <button
      {...named}
      {...waiting}
      className={className}
      ref={button}
      type="button"
    >
      {children}
    </button>
  );
  if (!Menu) return trigger;
  // Together they are all of it again, which the types cannot tell.
  const all = { ...menu, disabled, trigger } as unknown as Props;
  return <Menu {...all} />;
}
