/**
 * Who is reading: what an island needs to know about them to name people,
 * say dates, and call the API. It comes from the session the document already
 * resolved, so asking for it costs no request.
 */

import type { SessionContext } from "../../../../packages/contracts/generated/auth-client.ts";
import type { PersonNameOrder } from "./person-name.ts";
import type { TimePreferences } from "./time-presentation.ts";
import { dayOf } from "./when.ts";
import { resolveWorkspaceSession } from "./workspace-context.ts";

export interface Member extends TimePreferences {
  readonly nameOrder: PersonNameOrder;
  readonly role: SessionContext["member"]["role"];
  readonly workspaceId: string;
}

export function memberOf(session: SessionContext): Member {
  const { preferences } = session;
  return {
    effectiveTimezone: preferences?.effectiveTimezone ??
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: preferences?.locale ?? navigator.language,
    nameOrder: preferences?.contactNameOrder ?? "given_family_nickname",
    role: session.member.role,
    workspaceId: session.workspace.id,
  };
}

/** The signed-in member, or nothing when the session cannot be used. */
export async function loadMember(): Promise<Member | undefined> {
  const resolved = await resolveWorkspaceSession();
  return resolved.status === "ready" ? memberOf(resolved.session) : undefined;
}

/** The member's own calendar day right now. */
export function todayOf(member: TimePreferences): string {
  return dayOf(new Date(), member.effectiveTimezone);
}
