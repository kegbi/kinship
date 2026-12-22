/** Who may do what to whom on the members page, and the words for it. */

import type {
  ManagedMember,
  ProblemDetails,
  WorkspaceMembers,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

export type Invitation = WorkspaceMembers["invitations"][number];
export type Role = ManagedMember["role"];

export const ROLES: Readonly<Record<Role, string>> = {
  admin: "Admin",
  member: "Member",
  owner: "Owner",
};

/** What the member who is looking may do to one of the members. */
export interface MemberActions {
  readonly restore: boolean;
  readonly roles: readonly Role[];
  readonly suspend: boolean;
}

/**
 * Only an owner makes or changes an owner, and the last active owner stays
 * one. Nobody suspends themself: they leave, on their profile. The server
 * checks all of it again.
 */
export function memberActions(
  member: ManagedMember,
  you: { readonly id: string; readonly role: Role },
  members: readonly ManagedMember[],
): MemberActions {
  const active = member.status === "active";
  const lastOwner = member.role === "owner" && active &&
    members.filter(({ role, status }) =>
        role === "owner" && status === "active"
      ).length === 1;
  const allowed = !lastOwner &&
    (you.role === "owner" || (you.role === "admin" && member.role !== "owner"));
  return {
    restore: allowed && !active,
    roles: allowed && active
      ? (["owner", "admin", "member"] as const).filter((role) =>
        role !== member.role && (role !== "owner" || you.role === "owner")
      )
      : [],
    suspend: allowed && active && member.id !== you.id,
  };
}

/** Why an invitation was not sent, or that nobody knows. */
export function invitationRefusal(problem: ProblemDetails | undefined): string {
  if (problem?.code === "already_member") {
    return "They are a member already, or were one and left. Someone who left can’t be invited again.";
  }
  if (problem?.code === "invitation_forbidden") {
    return "Only an owner or admin can invite someone.";
  }
  return problem?.detail ??
    "The connection dropped before the answer came, so they may have the link already. Sending it again does no harm: only the newest one works.";
}
