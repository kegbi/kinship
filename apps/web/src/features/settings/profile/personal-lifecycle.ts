/**
 * What leaving this workspace or deleting the account would do, in words.
 *
 * The last active owner of a workspace can neither leave it nor delete their
 * account: nobody could manage it any more. The server refuses both, and the
 * page says so before anything is typed.
 */

import type { PersonalLifecyclePreview } from "../../../../../../packages/contracts/generated/auth-client.ts";

export type LifecycleAction = "delete" | "leave";

type Workspace = PersonalLifecyclePreview["blockingWorkspaces"][number];

const list = new Intl.ListFormat("en");

/** "Family and Work". */
export function named(workspaces: readonly Workspace[]): string {
  return list.format(workspaces.map(({ name }) => name));
}

/** The workspaces that need another owner before `action` is possible. */
export function lifecycleBlockers(
  action: LifecycleAction,
  preview: PersonalLifecyclePreview,
  workspaceId: string,
): readonly Workspace[] {
  return action === "delete"
    ? preview.blockingWorkspaces
    : preview.memberships.filter((membership) =>
      membership.finalOwner && membership.workspace.id === workspaceId
    ).map((membership) => membership.workspace);
}

/** What happens, before the member types that they want it. */
export function lifecycleWords(
  action: LifecycleAction,
  preview: PersonalLifecyclePreview,
  workspaceId: string,
): { readonly text: string; readonly title: string } {
  const here = preview.memberships.find(({ workspace }) =>
    workspace.id === workspaceId
  );
  if (action === "delete") {
    const all = named(preview.memberships.map(({ workspace }) => workspace));
    return {
      text:
        `You are signed out everywhere and leave ${all}. What you wrote there stays with the workspace. Your name, your sign-in, and your password are gone for good; only the record that you accepted the terms is kept.`,
      title: "Delete your account?",
    };
  }
  const others = preview.memberships.filter((membership) =>
    membership !== here && membership.status === "active"
  ).map(({ workspace }) => workspace);
  return {
    text:
      `This account can’t come back to it, not even with an invitation. What you wrote there stays. ${
        others.length === 0
          ? "It is your only workspace, so you can’t sign in any more until someone invites you to another one."
          : `You are still in ${named(others)}.`
      }`,
    title: `Leave ${here?.workspace.name ?? "this workspace"}?`,
  };
}
