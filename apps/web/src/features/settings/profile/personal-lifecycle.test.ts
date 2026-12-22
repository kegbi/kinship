import { describe, expect, it } from "vitest";
import type { PersonalLifecyclePreview } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { lifecycleBlockers, lifecycleWords } from "./personal-lifecycle.ts";

const home = { id: "home", name: "Home" };
const club = { id: "club", name: "Club" };

/** In both workspaces, and the only owner of those named. */
function preview(
  ...owned: readonly (typeof home)[]
): PersonalLifecyclePreview {
  return {
    activeSessionCount: 1,
    blockingWorkspaces: owned,
    confirmations: { deleteIdentity: "DELETE", leaveWorkspace: "LEAVE" },
    memberships: [home, club].map((workspace) => ({
      finalOwner: owned.includes(workspace),
      id: `member of ${workspace.id}`,
      role: "owner",
      status: "active",
      workspace,
    })),
    retainedLegalRecords: true,
    status: "ready",
  };
}

describe("leaving", () => {
  it("is held up by the workspaces nobody else could manage", () => {
    expect(lifecycleBlockers("leave", preview(), "home")).toEqual([]);
    expect(lifecycleBlockers("leave", preview(club), "home")).toEqual([]);
    expect(lifecycleBlockers("leave", preview(home), "home")).toEqual([home]);
    expect(lifecycleBlockers("delete", preview(home, club), "home"))
      .toEqual([home, club]);
  });

  it("says which workspaces are left, or that there is no way in any more", () => {
    expect(lifecycleWords("leave", preview(), "home").text)
      .toContain("still in Club");
    const { memberships, ...rest } = preview();
    const only = { ...rest, memberships: memberships.slice(0, 1) };
    expect(lifecycleWords("leave", only, "home").text)
      .toContain("can’t sign in");
    expect(lifecycleWords("delete", preview(), "home").text)
      .toContain("Home and Club");
  });
});
