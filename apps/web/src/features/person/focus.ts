/**
 * Where the focus goes when what had it is gone: the button that opened a
 * dialog went with the save, a notice was answered, a list came back.
 */

import { type RefObject, useLayoutEffect, useRef } from "react";
import type { PersonBlock } from "./sections.ts";

/** What stands for a block: its heading. */
export function headingOf(block: PersonBlock): HTMLElement | null {
  return block === "head"
    ? document.querySelector<HTMLElement>("#person-head h1")
    : document.getElementById(`person-${block}`);
}

/** Moves the focus to `block`, unless something on the page still has it. */
export function focusIfLost(block?: PersonBlock): void {
  const { activeElement, body } = document;
  if (activeElement && activeElement !== body) return;
  const next = (block && headingOf(block)) ??
    document.getElementById("person-add") ?? headingOf("head");
  next?.focus();
}

/** What a dialog that opens now is opened by: the button of an open menu. */
export function openerNow(): Element | null {
  return document.querySelector(
    '[aria-haspopup="menu"][aria-expanded="true"]',
  ) ?? document.activeElement;
}

/**
 * A dialog hands the focus back to what opened it. When that went with the
 * save, the dialog picks something used before, anywhere on the page: then
 * `block`, which the dialog was about, takes the focus instead.
 */
export function focusAfterDialog(
  opener: Element | null,
  block?: PersonBlock,
): void {
  const heading = block && headingOf(block);
  if (heading && !opener?.isConnected) heading.focus();
  else focusIfLost(block);
}

/** For what goes from the page by its own button: `block` takes the focus. */
export function useHandOver<Root extends HTMLElement>(
  block?: PersonBlock,
): RefObject<Root | null> {
  const root = useRef<Root>(null);
  useLayoutEffect(() => {
    const element = root.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      setTimeout(() => focusIfLost(block));
    };
  }, [block]);
  return root;
}
