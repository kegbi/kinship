/**
 * Accepting an invitation to a workspace (AUTH-002; GAP-033).
 *
 * `pages/internal/invite-shell.astro`, which the gateway serves for every
 * `/invite/:token` (ADR 0007), is public and stays React-free. It draws every
 * action hidden until this module wires it (REL-041, REL-045); this module
 * sets text, toggles `hidden`, and clones one `<template>`. The token leaves
 * the address bar at once and reaches only the API and the fragment that
 * hands it to sign-in or sign-up.
 */

import {
  acceptWorkspaceInvitation,
  getSession,
  inspectWorkspaceInvitation,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { ProblemDetails } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { setActiveWorkspace } from "../../../lib/workspace-context.ts";
import { cloneTemplate } from "../../shell/templates.ts";

/** The way in, once the invitation is accepted. */
export const INVITATION_OPEN_TEMPLATE_ID = "invitation-open-template";

const SCRUBBED_INVITATION_PATH = "/invite/continue";
type Navigate = (path: string) => void;
const browserNavigate: Navigate = (path) => globalThis.location.assign(path);

const NOT_USABLE = "This invitation can’t be used";
const REASONS: Readonly<Record<string, string>> = {
  already_member: "You already belong to this workspace.",
  invitation_expired: "It has expired. Ask for a new one.",
  invitation_invalid: "The link isn’t right. Ask for a new one.",
  invitation_revoked: "It was taken back.",
  invitation_used: "It has already been used.",
  invitation_wrong_user:
    "It is for a different email address than the one you are signed in with.",
};
const OPEN_AGAIN =
  "Kinship can’t be reached. Open the link from your email again in a moment.";

const reason = ({ code, detail }: ProblemDetails): string =>
  REASONS[code] ?? detail;

function captureInvitationToken(): string | undefined {
  const fragmentToken = new URLSearchParams(
    globalThis.location.hash.slice(1),
  ).get("token");
  const pathToken = globalThis.location.pathname.match(/^\/invite\/([^/]+)$/)
    ?.[1];
  const raw = fragmentToken ??
    (pathToken === "continue" ? undefined : pathToken);
  if (fragmentToken || pathToken) {
    history.replaceState({}, "", SCRUBBED_INVITATION_PATH);
  }
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export async function mountInvitationAcceptance(
  navigate: Navigate = browserNavigate,
): Promise<void> {
  const find = <T extends HTMLElement>(id: string) =>
    document.querySelector<T>(`#${id}`);
  const heading = find("invitation-heading");
  const detail = find("invitation-detail");
  const actions = find("invitation-actions");
  const accept = find<HTMLButtonElement>("accept-invitation");
  const signIn = find<HTMLAnchorElement>("invitation-sign-in");
  const newcomer = find("invitation-new");
  if (!heading || !detail || !actions || !accept || !signIn || !newcomer) {
    return;
  }
  // Back from signing in or confirming an address: the server holds the
  // invitation in a cookie, and there is no token to send.
  const continuing = globalThis.location.pathname === SCRUBBED_INVITATION_PATH;
  let token = captureInvitationToken();
  if (!token && !continuing) {
    heading.textContent = NOT_USABLE;
    detail.textContent = REASONS.invitation_invalid!;
    return;
  }
  const inspected = await inspectWorkspaceInvitation(token).catch(() =>
    undefined
  );
  if (!inspected?.ok) {
    token = undefined;
    if (inspected && inspected.problem.status < 500) {
      heading.textContent = NOT_USABLE;
      detail.textContent = reason(inspected.problem);
    } else detail.textContent = OPEN_AGAIN;
    return;
  }
  const { email, role, workspaceName } = inspected.value;
  heading.textContent = `Join ${workspaceName}`;
  detail.textContent = `The invitation is for ${email}, as ${
    role === "admin" ? "an admin" : "a member"
  }.`;
  const session = await getSession().catch(() => undefined);
  const known = session?.ok === true || continuing;
  accept.hidden = !known;
  signIn.hidden = known;
  newcomer.hidden = known;
  const handOver = (link: HTMLAnchorElement | null, page: string): void => {
    link?.addEventListener("click", (event) => {
      if (!token) return;
      event.preventDefault();
      const handoff = token;
      token = undefined;
      navigate(`${page}#invite=${encodeURIComponent(handoff)}`);
    });
  };
  handOver(signIn, "/auth/sign-in");
  handOver(newcomer.querySelector("a"), "/auth/sign-up");
  accept.addEventListener("click", async () => {
    accept.disabled = true;
    detail.textContent = "One moment…";
    const result = await acceptWorkspaceInvitation(token).catch(() =>
      undefined
    );
    accept.disabled = false;
    if (result?.ok) {
      token = undefined;
      const { next, workspace } = result.value;
      setActiveWorkspace(workspace.id);
      heading.textContent = `Welcome to ${workspace.name}`;
      detail.textContent = "";
      const open = cloneTemplate(INVITATION_OPEN_TEMPLATE_ID);
      open?.querySelector("a")?.setAttribute("href", next);
      actions.replaceChildren(...open ? [open] : []);
      return;
    }
    const refused = result && result.problem.status < 500;
    // Without an answer it may have been accepted all the same, so the token
    // is as spent as a refused one.
    if (!result || refused) token = undefined;
    if (refused) heading.textContent = NOT_USABLE;
    accept.hidden = refused || (!token && !continuing);
    detail.textContent = refused
      ? reason(result.problem)
      : accept.hidden
      ? OPEN_AGAIN
      : "That didn’t work. Try again in a moment.";
  });
  // Revealed only once the handoff above is wired: an earlier click on a
  // plain link would leave without the invitation.
  actions.hidden = false;
}
