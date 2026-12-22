/**
 * The protected application shell (GAP-033): the session gate, the member and
 * Add menus, the workspace switcher, sign-out, and the member's layout width.
 *
 * `ApplicationLayout.astro` draws every piece of it. The access state's three
 * answers (sign in, retry, and a page the member may not open) and the
 * switcher's `<option>` are `<template>`s this module clones; it never builds
 * an element itself.
 */

import {
  getSession,
  type SessionContext,
  signOut,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import {
  MEMBER_LAYOUT_SAVED_EVENT,
  type MemberLayoutSavedDetail,
} from "../../../lib/app-shell.ts";
import { nameInitials } from "../../../lib/person-name.ts";
import {
  clearActiveWorkspace,
  onSessionRevalidated,
  requestWorkspaceChange,
  resolveWorkspaceSession,
  setActiveWorkspace,
} from "../../../lib/workspace-context.ts";
import { mountMenu } from "../menu/menu.ts";
import {
  ACCESS_FORBIDDEN_TEMPLATE_ID,
  ACCESS_SIGN_IN_TEMPLATE_ID,
  ACCESS_UNAVAILABLE_TEMPLATE_ID,
  cloneTemplate,
  WORKSPACE_OPTION_TEMPLATE_ID,
} from "../templates.ts";
import { clearToasts, showToast } from "../toasts/toasts.ts";

type Navigate = (path: string) => void;

const browserNavigate: Navigate = (path) => globalThis.location.assign(path);

interface ShellElements {
  readonly access: HTMLElement;
  readonly root: HTMLElement;
  readonly select: HTMLSelectElement;
  readonly signOutButton: HTMLButtonElement;
  readonly switcher: HTMLElement;
}

const ADMIN_PAGES: ReadonlySet<string> = new Set([
  "people.audit",
  "settings.api-access",
  "settings.audit",
  "settings.export",
  "settings.integrations",
  "settings.members",
  "settings.personalization",
  "settings.storage",
  "settings.workspace",
]);
const OWNER_PAGE = "settings.workspace-danger";

function shellElements(): ShellElements | undefined {
  const find = <Found extends HTMLElement>(selector: string) =>
    document.querySelector<Found>(selector);
  const access = find("#access-state");
  const root = find("#protected-shell");
  const select = find<HTMLSelectElement>("#workspace-switcher");
  const signOutButton = find<HTMLButtonElement>("#member-sign-out");
  const switcher = find("#workspace-switcher-container");
  return access && root && select && signOutButton && switcher
    ? { access, root, select, signOutButton, switcher }
    : undefined;
}

/** Hides the shell and shows template `id` as the whole access state. */
function showAccess(
  elements: ShellElements,
  id: string,
  prepare?: (content: DocumentFragment) => void,
): void {
  const content = cloneTemplate(id);
  if (content) prepare?.(content);
  elements.root.hidden = true;
  elements.access.hidden = false;
  elements.access.replaceChildren(...content ? [content] : []);
  elements.access.focus();
}

function showSignIn(elements: ShellElements): void {
  showAccess(elements, ACCESS_SIGN_IN_TEMPLATE_ID);
}

function showForbidden(elements: ShellElements, pageId: string): void {
  showAccess(elements, ACCESS_FORBIDDEN_TEMPLATE_ID, (content) => {
    if (pageId === OWNER_PAGE) {
      content.querySelector("p")!.textContent =
        "Only an owner of this workspace can.";
    }
    if (pageId === "people.audit") {
      const link = content.querySelector("a")!;
      link.href = "/app/people";
      link.textContent = "Back to people";
    }
  });
  const main = document.querySelector<HTMLElement>("#forbidden-main-content");
  const skipLink = document.querySelector<HTMLAnchorElement>(".skip-link");
  if (skipLink && main) {
    skipLink.href = `#${main.id}`;
    skipLink.addEventListener("click", () => main.focus());
  }
}

/** Whether the member may use the page; when not, it is already gone. */
function admitted(
  elements: ShellElements,
  session: SessionContext,
  navigate: Navigate,
): boolean {
  const owner = session.member.role === "owner";
  const admin = owner || session.member.role === "admin";
  const remove = (selector: string): void =>
    document.querySelectorAll(selector).forEach((node) => node.remove());
  if (!admin) remove("[data-requires-workspace-admin]");
  if (!owner) remove("[data-requires-workspace-owner]");
  const pageId = document.body.dataset.pageId ?? "";
  if (
    pageId === OWNER_PAGE && !owner ||
    !admin &&
      (ADMIN_PAGES.has(pageId) || pageId.startsWith("settings.import"))
  ) {
    showForbidden(elements, pageId);
    return false;
  }
  if (
    (session.requiredLegalDocuments ?? []).length > 0 &&
    pageId !== "compliance.accept"
  ) {
    const next = `${globalThis.location.pathname}${globalThis.location.search}`;
    navigate(`/app/compliance?next=${encodeURIComponent(next)}`);
    return false;
  }
  return true;
}

function drawMember(elements: ShellElements, session: SessionContext): void {
  for (
    const target of document.querySelectorAll<HTMLElement>(
      "[data-workspace-name]",
    )
  ) target.textContent = session.workspace.name;
  const portrait = document.querySelector<HTMLElement>(
    "[data-member-portrait]",
  );
  const name = session.principal.displayName;
  if (portrait && name) portrait.textContent = nameInitials(name);
  const options: HTMLOptionElement[] = [];
  for (const workspace of session.workspaces) {
    const option = cloneTemplate(WORKSPACE_OPTION_TEMPLATE_ID)
      ?.querySelector("option");
    if (!option) continue;
    option.value = workspace.id;
    option.textContent = workspace.name;
    option.selected = workspace.id === session.workspace.id;
    options.push(option);
  }
  elements.select.replaceChildren(...options);
  elements.switcher.hidden = session.workspaces.length <= 1;
}

/**
 * Every browser brings what the Tab key leads to into the window, but WebKit
 * leaves it under the header or a phone's bar, as if `scroll-padding` were not
 * there. Asked for in so many words, it does heed it. Past the last control
 * the focus is on the page itself, which is left alone: Chromium would go on
 * from wherever the page was scrolled to.
 */
function keepFocusClearOfTheBars(): void {
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (focused === document.body) return;
      focused?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  });
}

/**
 * Resolves the session and draws the shell, and answers the session once the
 * member may use the page: `undefined` while they are signed out, the
 * session is unavailable, the page is not theirs to open, or a legal review
 * comes first. The header's islands wait for this answer (FER-01).
 */
export async function mountApplicationShell(
  navigate: Navigate = browserNavigate,
): Promise<SessionContext | undefined> {
  const elements = shellElements();
  if (!elements) return undefined;
  elements.root.dataset.fluidLayout = "false";
  const resolved = await resolveWorkspaceSession();
  if (resolved.status === "unavailable") {
    showAccess(elements, ACCESS_UNAVAILABLE_TEMPLATE_ID, (content) => {
      content.querySelector("button")?.addEventListener(
        "click",
        () => globalThis.location.reload(),
      );
    });
    return undefined;
  }
  if (resolved.status !== "ready") {
    showSignIn(elements);
    return undefined;
  }
  const session = resolved.session;
  if (!admitted(elements, session, navigate)) return undefined;
  drawMember(elements, session);
  elements.access.hidden = true;
  elements.root.hidden = false;
  clearToasts();
  keepFocusClearOfTheBars();

  let activeWorkspaceId = session.workspace.id;
  // The layout width comes with the session (AUD-F3); without it, or without
  // a session, the layout stays fixed.
  const applyLayout = (current?: SessionContext): void => {
    elements.root.dataset.fluidLayout = String(
      current?.preferences?.fluidLayout ?? false,
    );
  };
  elements.root.addEventListener(MEMBER_LAYOUT_SAVED_EVENT, (event) => {
    const saved = (event as CustomEvent<MemberLayoutSavedDetail>).detail;
    if (saved.workspaceId !== activeWorkspaceId || elements.root.hidden) return;
    elements.root.dataset.fluidLayout = String(saved.fluidLayout);
  });
  applyLayout(session);
  onSessionRevalidated((revalidated) => {
    if (revalidated.status === "access-lost") {
      applyLayout();
      showSignIn(elements);
    } else if (revalidated.status === "ready") {
      if (admitted(elements, revalidated.session, navigate)) {
        drawMember(elements, revalidated.session);
        activeWorkspaceId = revalidated.session.workspace.id;
        applyLayout(revalidated.session);
      } else {
        applyLayout();
      }
    }
  });

  for (
    const toggle of document.querySelectorAll<HTMLButtonElement>(
      ".header-menu > button",
    )
  ) {
    const menu = toggle.nextElementSibling;
    if (menu instanceof HTMLElement) mountMenu(toggle, menu);
  }

  elements.select.addEventListener("change", async () => {
    const hadFocus = document.activeElement === elements.select;
    const change = requestWorkspaceChange(
      activeWorkspaceId,
      elements.select.value,
    );
    if (!change.allowed) {
      elements.select.value = activeWorkspaceId;
      showToast({
        message: "You’re still in this workspace, with your changes kept.",
        tone: "warning",
      });
      if (hadFocus) elements.select.focus();
      return;
    }
    elements.select.disabled = true;
    const selected = await getSession(elements.select.value).catch(() =>
      undefined
    );
    if (selected?.ok) {
      if (setActiveWorkspace(selected.value.workspace.id)) {
        change.proceed();
        activeWorkspaceId = selected.value.workspace.id;
        applyLayout();
        elements.select.disabled = false;
        navigate(
          `${globalThis.location.pathname}${globalThis.location.search}`,
        );
        return;
      }
      showToast({
        message:
          "Your browser would not store the choice, so you’re still in this workspace. Allow storage for this site and try again.",
        tone: "error",
      });
    } else {
      showToast({
        message: "That workspace can’t be opened. You’re still in this one.",
        tone: "error",
      });
    }
    elements.select.value = activeWorkspaceId;
    elements.select.disabled = false;
    if (hadFocus) elements.select.focus();
  });

  elements.signOutButton.addEventListener("click", async () => {
    elements.signOutButton.disabled = true;
    const result = await signOut().catch(() => undefined);
    if (result?.ok) {
      clearActiveWorkspace();
      applyLayout();
      navigate(result.value.next);
      return;
    }
    elements.signOutButton.disabled = false;
    showToast({
      message:
        "You’re still signed in. Check your connection and sign out again.",
      tone: "error",
    });
  });
  return session;
}
