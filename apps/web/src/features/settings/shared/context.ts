/**
 * What a settings surface needs before its first read (GAP-033): the active
 * workspace, the member's role in it, and, for a surface that shows
 * instants, the member's time preferences. It renders nothing.
 */

import type { SessionContext } from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { TimePreferences } from "../../../lib/time-presentation.ts";
import { resolveWorkspaceSession } from "../../../lib/workspace-context.ts";
import { sessionNeedsPassword } from "./reauthentication.ts";

export interface SettingsContext {
  readonly workspaceId: string;
  readonly role: SessionContext["member"]["role"];
  /**
   * Whether a sensitive form should draw its password field up front: the
   * session is past the three-hour grace (REL-137). Present only when asked
   * for with `stepUp`.
   */
  readonly passwordRequired?: boolean;
  readonly timePreferences?: TimePreferences | undefined;
}

/**
 * Resolves the session, with the time preferences it carries when
 * `timePreferences` is set (AUD-F3), and whether a sensitive form needs the
 * current password when `stepUp` is set (REL-137); answers `undefined` when
 * the session could not be confirmed.
 */
export async function resolveSettingsContext(
  options: {
    readonly stepUp?: boolean;
    readonly timePreferences?: boolean;
  } = {},
): Promise<SettingsContext | undefined> {
  const session = await resolveWorkspaceSession();
  if (session.status !== "ready") return undefined;
  const workspaceId = session.session.workspace.id;
  const role = session.session.member.role;
  const stepUp = options.stepUp
    ? { passwordRequired: sessionNeedsPassword(session.session) }
    : {};
  if (!options.timePreferences) return { role, workspaceId, ...stepUp };
  return {
    role,
    timePreferences: session.session.preferences,
    workspaceId,
    ...stepUp,
  };
}

/** Where a settings island sends the reader after an action ends the page. */
export type Navigate = (path: string) => void;

/** The browser's own navigation, which the islands use outside tests. */
export const browserNavigate: Navigate = (path) =>
  globalThis.location.assign(path);

/** Whether `role` manages workspace-wide settings. */
export function managesWorkspace(role: SettingsContext["role"]): boolean {
  return role === "owner" || role === "admin";
}
