/**
 * Mounting the sign-in dialog into the application layout (REL-138).
 *
 * `ApplicationLayout.astro` reserves `[data-session-dialog-root]` on every
 * protected page. The shell imports this the first time a session ends under
 * the page, so a page whose session lasts never loads React for it. Mounting
 * again keeps the one instance.
 */

import { mountIsland } from "../../islands/core/index.ts";
import { SESSION_DIALOG_ISLAND, SessionDialog } from "./session-dialog.tsx";

export function mountSessionDialog(): () => void {
  const root = document.querySelector<HTMLElement>(
    "[data-session-dialog-root]",
  );
  if (!root || root.dataset.island) return () => undefined;
  return mountIsland(root, SESSION_DIALOG_ISLAND, <SessionDialog />);
}
