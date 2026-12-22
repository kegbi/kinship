/**
 * What the pages around signing in say above their form, and the words the
 * sign-in dialog shares with them.
 */

import type { ProblemDetails } from "../../../../../packages/contracts/generated/auth-client.ts";

export const UNREACHABLE =
  "Kinship can’t be reached. Check your connection and try again.";

/**
 * Says how an attempt stands. One still on its way is said to a screen reader
 * only, because everyone else sees the button wait; anything else takes the
 * focus, so it is read before the fields are.
 */
export function say(
  status: HTMLElement,
  kind: "busy" | "done" | "problem",
  words: string,
): void {
  status.className = kind === "busy"
    ? "sr-only"
    : kind === "problem"
    ? "sign-status problem"
    : "sign-status";
  status.textContent = words;
  if (kind !== "busy") status.focus();
}

/** What both steps of signing in may answer besides "that isn’t right". */
function refusal(problem: ProblemDetails): string | undefined {
  if (problem.status >= 500) return UNREACHABLE;
  if (problem.code === "authentication_rate_limited") {
    return "Too many tries. Wait a few minutes, then sign in again.";
  }
  return problem.code === "membership_inactive"
    ? "That was right, but your place in this workspace is not active. Ask its owner to let you back in."
    : undefined;
}

/** What a refused email and password tell the person. */
export function signInProblem(problem: ProblemDetails): string {
  return refusal(problem) ?? "The email or the password isn’t right.";
}

/** What a refused code tells the person. */
export function codeProblem(problem: ProblemDetails): string {
  return refusal(problem) ??
    (problem.code === "mfa_challenge_expired"
      ? "That took too long. Sign in again to get another try."
      : "That code isn’t right. Wait for the next one, or use a recovery code.");
}
