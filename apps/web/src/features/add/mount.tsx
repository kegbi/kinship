/**
 * Mounting the Add dialogs into `[data-add-root]`, which the application
 * layout keeps on every page. The shell imports this on the first press of a
 * `data-add` button and hands that button over; mounting again keeps the one
 * owner and whatever is half written in it.
 */

import { mountIsland } from "../../islands/core/index.ts";
import { AddDialogs } from "./add-dialogs.tsx";

export function mountAdd(opener?: HTMLButtonElement): () => void {
  const root = document.querySelector<HTMLElement>("[data-add-root]");
  if (!root || root.dataset.island) return () => undefined;
  return mountIsland(
    root,
    "add",
    <AddDialogs {...(opener ? { opener } : {})} />,
  );
}
