/**
 * What can be done with one thing (Base UI `menu`): Edit, Delete, and the
 * rest live here instead of standing on every row. The trigger is a button of
 * its own with three dots, or the whole row; either opens by click, touch, or
 * key, so nothing waits for a hover.
 */

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import type { ReactElement, ReactNode } from "react";
import { checkIcon, moreIcon } from "../../lib/icons.ts";
import { Icon } from "./icon.tsx";
import { buttonVariants } from "./variants.ts";

export interface MenuProps {
  readonly align?: "center" | "end" | "start";
  /** The menu's items. */
  readonly children: ReactNode;
  readonly disabled?: boolean;
  /** Where the focus goes when the menu closes; the trigger unless told. */
  readonly finalFocus?: MenuPrimitive.Popup.Props["finalFocus"];
  /** What the three dots are about: "More for Ada Lovelace". */
  readonly label: string;
  /** The element that opens the menu, when it is not the three dots. */
  readonly trigger?: ReactElement<Record<string, unknown>>;
}

export function Menu(props: MenuProps) {
  return (
    <MenuPrimitive.Root modal={false}>
      {props.trigger
        ? (
          <MenuPrimitive.Trigger
            disabled={props.disabled === true}
            render={props.trigger}
          />
        )
        : (
          <MenuPrimitive.Trigger
            aria-label={props.label}
            className={buttonVariants({ size: "icon", variant: "ghost" })}
            disabled={props.disabled === true}
          >
            <Icon path={moreIcon} />
          </MenuPrimitive.Trigger>
        )}
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          align={props.align ?? "end"}
          className="isolate z-50"
          collisionPadding={12}
          sideOffset={4}
        >
          <MenuPrimitive.Popup
            aria-label={props.label}
            className="menu"
            finalFocus={props.finalFocus}
          >
            {props.children}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}

export interface MenuItemProps {
  readonly children: ReactNode;
  readonly disabled?: boolean;
  /** Goes there instead of doing something here. */
  readonly href?: string;
  readonly icon?: string;
  readonly onSelect?: () => void;
  readonly tone?: "danger";
}

export function MenuItem(props: MenuItemProps) {
  const content = (
    <>
      {props.icon ? <Icon path={props.icon} /> : null}
      <span>{props.children}</span>
    </>
  );
  if (props.href !== undefined) {
    return (
      <MenuPrimitive.LinkItem className="menu-item" href={props.href}>
        {content}
      </MenuPrimitive.LinkItem>
    );
  }
  return (
    <MenuPrimitive.Item
      className="menu-item"
      data-tone={props.tone}
      disabled={props.disabled === true}
      {...(props.onSelect ? { onClick: props.onSelect } : {})}
    >
      {content}
    </MenuPrimitive.Item>
  );
}

/** One of a few, with a tick at the one that holds: the order of a list. */
export function MenuChoices<Value extends string>(
  props: {
    readonly choices: readonly {
      readonly name: string;
      readonly value: Value;
    }[];
    readonly label: string;
    readonly onChange: (value: Value) => void;
    readonly value: Value;
  },
) {
  return (
    <MenuPrimitive.RadioGroup
      aria-label={props.label}
      onValueChange={(value: Value) => props.onChange(value)}
      value={props.value}
    >
      {props.choices.map(({ name, value }) => (
        <MenuPrimitive.RadioItem
          className="menu-item"
          closeOnClick
          key={value}
          value={value}
        >
          <span className="row-main">{name}</span>
          <MenuPrimitive.RadioItemIndicator className="flex-none">
            <Icon path={checkIcon} />
          </MenuPrimitive.RadioItemIndicator>
        </MenuPrimitive.RadioItem>
      ))}
    </MenuPrimitive.RadioGroup>
  );
}

/** Something that is on or off, with a tick while it is on. */
export function MenuCheck(
  props: {
    readonly checked: boolean;
    readonly children: ReactNode;
    readonly onChange: (checked: boolean) => void;
  },
) {
  return (
    <MenuPrimitive.CheckboxItem
      checked={props.checked}
      className="menu-item"
      closeOnClick
      onCheckedChange={(checked) => props.onChange(checked)}
    >
      <span className="row-main">{props.children}</span>
      <MenuPrimitive.CheckboxItemIndicator className="flex-none">
        <Icon path={checkIcon} />
      </MenuPrimitive.CheckboxItemIndicator>
    </MenuPrimitive.CheckboxItem>
  );
}

/** A rule before what cannot be undone. */
export function MenuLine() {
  return <MenuPrimitive.Separator className="menu-line" />;
}
