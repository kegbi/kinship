/** What merging two people says before it is done, without the dialog. */

import type {
  PersonMergeConflict,
  ProblemDetails,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

/** A person as the dialog shows them. */
export interface MergePerson {
  readonly avatar?: { readonly color: string; readonly imageUrl?: string };
  readonly familyName?: string;
  readonly givenName: string;
  readonly id: string;
  readonly middleName?: string;
  readonly nickname?: string;
}

/** One thing both people have and only one of them can keep. */
export interface MergeDifference {
  readonly discarded: string;
  readonly fact: string;
  readonly kept: string;
}

const FACTS: Readonly<Record<PersonMergeConflict["fact"], string>> = {
  avatar: "Photo",
  birthday: "Birthday",
  deceased: "Date of death",
  "first-meeting": "How you met",
  first_met: "The day you met",
  "stay-in-touch": "How often to be in touch",
};

export function mergeDifference(
  { discarded, fact, kept }: PersonMergeConflict,
): MergeDifference {
  // The server describes a date in full, but a photo only by whose it is.
  return fact === "avatar"
    ? { discarded: "the other one", fact: FACTS.avatar, kept: "their own" }
    : { discarded, fact: FACTS[fact], kept };
}

/** What goes over to whoever stays, and what becomes of the other page. */
export function mergeMoves(moves: number, stays: string): string {
  if (moves === 0) return "The other page is empty and goes away.";
  return `${
    moves === 1 ? "1 thing moves" : `${moves} things move`
  } to ${stays}, and the other page goes away. What both have is kept once.`;
}

/** Refusals that mean one of the two is not as the member was shown. */
const CHANGED: ReadonlySet<string> = new Set([
  "merge_conflicts_changed",
  "person_stale",
]);

export function changedMeanwhile(problem: ProblemDetails | undefined): boolean {
  return CHANGED.has(problem?.code ?? "");
}

/** Why it was not done. An answer that never came proves neither. */
export function mergeProblem(problem: ProblemDetails | undefined): string {
  if (!problem) {
    return "The connection dropped before the answer came. Try again.";
  }
  if (changedMeanwhile(problem)) {
    return "One of them was changed in the meantime. This is how it is now.";
  }
  return problem.code === "merge_both_members"
    ? "Both are members here, and each needs a page of their own, so they can’t be merged."
    : problem.detail;
}
