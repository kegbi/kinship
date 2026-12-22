/**
 * The protected layout's one script (FER-01): the shell first, and the
 * header's three React islands only for a signed-in member, each when it is
 * first needed.
 *
 * `ApplicationLayout.astro` draws the search field, the Add menu, and the
 * bell statically, so the header is whole before any React loads. Nothing
 * here imports an island until `mountApplicationShell` answers a ready
 * session: a signed-out visitor, an unavailable session, a forbidden route,
 * or a pending legal review loads none. Then each island is its own dynamic
 * import, so opening one never downloads the others:
 *
 * - the search palette mounts on the first `pointerenter`, `focusin`, or
 *   `keydown` on the header's search, on a click of its icon button, or on
 *   its Ctrl+K or `/` shortcut, or at once when the field already holds the
 *   focus or a query, and its chunk is prefetched when the browser is idle;
 * - the Add dialogs (`features/add/`) load on the first click on a button
 *   that adds something, wherever it stands, then open from that button;
 * - the bell keeps its count without React (`notification-count.ts`) and
 *   loads its panel on the first click.
 *
 * An island that cannot load says so in one toast, shown again only once
 * that one is gone, and the next intent tries again.
 */

import type { SessionContext } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { whenIdle } from "../../../lib/idle.ts";
import { searchShortcut } from "../../../islands/global-people-search/shortcuts.ts";
import { ADD_OPENER, openerOf } from "../../add/openers.ts";
import { installSessionRecovery } from "../../session-recovery/session-recovery.ts";
import { mountApplicationShell } from "../application-shell/application-shell.ts";
import { showToastOnce } from "../toasts/toasts.ts";
import {
  mountNotificationCount,
  type NotificationPanelModule,
} from "../notifications/notification-count.ts";

/** The parts of the palette's module the shell calls. */
export interface SearchModule {
  mountGlobalPeopleSearch(
    navigate?: (path: string) => void,
    initialOpener?: HTMLElement | null,
  ): () => void;
}

/** The part of the Add dialogs' module the shell calls. */
export interface AddModule {
  mountAdd(opener?: HTMLButtonElement): () => void;
}

/** How the shell imports each island; tests replace them. */
export interface ShellIslandLoaders {
  readonly add: () => Promise<AddModule>;
  readonly bell: () => Promise<NotificationPanelModule>;
  readonly search: () => Promise<SearchModule>;
}

const LOADERS: ShellIslandLoaders = {
  add: () => import("../../add/mount.tsx"),
  bell: () => import("../notifications/notification-bell.tsx"),
  search: () => import("../../../islands/global-people-search/mount.tsx"),
};

const SEARCH_INTENTS = ["pointerenter", "focusin", "keydown"] as const;

/** Browsers keep a failed import, so only a new page can load it. */
const FAILED = "That didn’t load. Reload the page and try again.";

const nothing = (): void => undefined;

/**
 * Mounts the palette on the first intent toward the header's search, or at
 * once when the field already holds the focus or a query as the session
 * becomes ready (APR-008). Who asked it to open before it loaded — Ctrl+K,
 * or its Search button — is remembered until it mounts, so the palette opens
 * for them; the last key pressed in the field while it loaded is replayed on
 * the mounted field, and a load that fails on an intent says so. Answers the
 * function that stops waiting.
 */
function wireSearch(load: ShellIslandLoaders["search"]): () => void {
  const container = document.querySelector<HTMLElement>(
    "[data-global-people-search]",
  );
  if (!container) return nothing;
  const field = container.querySelector<HTMLInputElement>("input");
  let loading: Promise<void> | undefined;
  let opener: HTMLElement | null | undefined;
  let openButton = false;
  let pressed: KeyboardEvent | undefined;
  // Only a member who focused, typed, clicked, or pressed a shortcut hears
  // that the palette could not load; a pointer passing over it does not.
  let explicitIntent = false;

  const mount = (explicit = true): void => {
    explicitIntent ||= explicit;
    loading ??= load().then((module) => {
      disarm();
      module.mountGlobalPeopleSearch(undefined, opener);
      if (openButton && opener === undefined) {
        container.querySelector<HTMLButtonElement>(
          "[data-global-people-search-open]",
        )?.click();
      }
      replay();
    }, () => {
      // The failed attempt's asks are spent: a later hover only mounts.
      loading = undefined;
      opener = undefined;
      openButton = false;
      pressed = undefined;
      if (explicitIntent) {
        showToastOnce({ message: FAILED, tone: "error" });
      }
      explicitIntent = false;
    });
  };
  // A key the static field received fired no handler of the palette's; the
  // shortcut listener has already answered the ones it handles.
  const replay = (): void => {
    const key = pressed;
    pressed = undefined;
    const active = document.activeElement;
    if (
      !key || key.defaultPrevented || !(active instanceof HTMLInputElement) ||
      active.id !== field?.id || !container.contains(active)
    ) return;
    active.dispatchEvent(
      new KeyboardEvent("keydown", {
        altKey: key.altKey,
        bubbles: true,
        cancelable: true,
        ctrlKey: key.ctrlKey,
        key: key.key,
        metaKey: key.metaKey,
        shiftKey: key.shiftKey,
      }),
    );
  };
  const intent = (event: Event): void => {
    if (event instanceof KeyboardEvent && event.target === field) {
      pressed = event;
    }
    mount(event.type !== "pointerenter");
  };
  const click = (event: MouseEvent): void => {
    if (
      event.target instanceof Element &&
      event.target.closest("[data-global-people-search-open]")
    ) {
      openButton = true;
      mount();
    }
  };
  const shortcut = (event: KeyboardEvent): void => {
    const asked = searchShortcut(event);
    if (!asked) return;
    event.preventDefault();
    if (asked === "focus-field") {
      // Focusing the field is itself an intent, which mounts the palette.
      field?.focus();
      return;
    }
    const active = document.activeElement;
    opener = active instanceof HTMLElement && active !== document.body
      ? active
      : null;
    mount();
  };
  const disarm = (): void => {
    for (const type of SEARCH_INTENTS) {
      container.removeEventListener(type, intent);
    }
    container.removeEventListener("click", click);
    document.removeEventListener("keydown", shortcut);
  };

  for (const type of SEARCH_INTENTS) container.addEventListener(type, intent);
  container.addEventListener("click", click);
  document.addEventListener("keydown", shortcut);
  if (field && (field.value !== "" || document.activeElement === field)) {
    mount();
  }
  whenIdle(() => void load().catch(() => undefined));
  return disarm;
}

/**
 * Enables every button that adds something, including ones drawn later, and
 * loads the Add dialogs on the first press of one. The island then owns the
 * buttons; if it cannot load, a toast says so and the next press tries again.
 * Answers the function that stops waiting.
 */
function wireAdd(load: ShellIslandLoaders["add"]): () => void {
  const enable = (): void => {
    for (
      const opener of document.querySelectorAll<HTMLButtonElement>(
        `${ADD_OPENER}[data-add-waits]`,
      )
    ) {
      opener.disabled = false;
      delete opener.dataset.addWaits;
    }
  };
  const observer = new MutationObserver(enable);
  const click = (event: MouseEvent): void => {
    const opener = openerOf(event.target);
    if (!opener) return;
    document.removeEventListener("click", click);
    void load().then(
      (module) => void module.mountAdd(opener),
      () => {
        document.addEventListener("click", click);
        showToastOnce({ message: FAILED, tone: "error" });
      },
    );
  };
  enable();
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("click", click);
  return () => {
    observer.disconnect();
    document.removeEventListener("click", click);
  };
}

/**
 * Wires the header's three islands for the member of `session`, and answers
 * the function that stops waiting for the ones not loaded yet.
 */
export function mountShellIslands(
  session: SessionContext,
  loaders: ShellIslandLoaders = LOADERS,
): () => void {
  const stops = [
    wireSearch(loaders.search),
    wireAdd(loaders.add),
    mountNotificationCount(session.workspace.id, loaders.bell),
  ];
  return () => stops.forEach((stop) => stop());
}

/**
 * Recovers an ended session in place for the member of `session` (REL-138):
 * wraps the page's `fetch` and loads the one sign-in dialog the first time a
 * request finds the session gone. Answers the function that stops it.
 */
export function startSessionRecovery(session: SessionContext): () => void {
  return installSessionRecovery({
    loadDialog: async () => {
      const { mountSessionDialog } = await import(
        "../../session-recovery/mount.tsx"
      );
      mountSessionDialog();
    },
    userId: session.principal.userId,
    workspaceId: session.workspace.id,
  });
}

/**
 * The layout script: the shell, then its islands for a ready session, and
 * `onSession` (the layout passes `startSessionRecovery`) for what the page
 * does with the ready session itself. Answers the function that stops waiting
 * for the islands.
 */
export async function startApplicationShell(
  loaders: ShellIslandLoaders = LOADERS,
  onSession?: (session: SessionContext) => unknown,
): Promise<() => void> {
  const session = await mountApplicationShell();
  if (!session) return nothing;
  onSession?.(session);
  return mountShellIslands(session, loaders);
}
