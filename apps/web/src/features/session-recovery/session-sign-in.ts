/**
 * Signing in from the in-place dialog (REL-138): the sign-in calls, what their
 * answers mean for the requests that wait, and the actions the dialog calls.
 *
 * Only the dialog imports this module, so it loads with the dialog. A page
 * whose session lasts loads the queue in `session-recovery.ts` and no more.
 */

import {
  completeMfa,
  getSession,
  signIn,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  mfaProblemMessage,
  signInProblemMessage,
} from "../auth/credentials/auth-forms.ts";
import {
  activeRecovery,
  dialogState,
  dispatch,
  type Recovery,
  settle,
  subscribe,
} from "./session-recovery.ts";

/** What the sign-in call takes; the one place a new field is added. */
export type SessionCredentials = Pick<
  Parameters<typeof signIn>[0],
  "email" | "password"
>;

/** The answer of a sign-in step that did not need the dialog's reducer. */
async function confirmMember(recovery: Recovery): Promise<void> {
  const answer = await getSession().catch(() => undefined);
  if (!answer?.ok) {
    dispatch({
      message: "Signed in, but your session could not be confirmed. Try again.",
      type: "rejected",
    });
    return;
  }
  if (answer.value.principal.userId !== recovery.options.userId) {
    dispatch({ type: "different-member" });
    // Never replay into another member's session; the page restarts for them.
    (recovery.options.reload ?? (() => globalThis.location.reload()))();
    return;
  }
  dispatch({ type: "signed-in" });
  settle(recovery, true);
}

const UNAVAILABLE = "Sign-in is temporarily unavailable. Please try again.";

export const sessionDialog = {
  /** Closes the dialog; each waiting request keeps its original answer. */
  cancel(): void {
    const recovery = activeRecovery();
    if (!recovery || !["credentials", "mfa"].includes(dialogState().phase)) {
      return;
    }
    settle(recovery, false);
  },
  /** The address last submitted, so a refused attempt keeps it. */
  getEmail: (): string => activeRecovery()?.email ?? "",
  getState: dialogState,
  subscribe,
  async submitCredentials(credentials: SessionCredentials): Promise<void> {
    const recovery = activeRecovery();
    if (!recovery || dialogState().phase !== "credentials") return;
    dispatch({ type: "submit-credentials" });
    recovery.email = credentials.email;
    const result = await signIn({
      ...credentials,
      // The sign-in form keeps the device signed in by default (REL-136), and
      // a member signing back in mid-task chose that page, so this does too.
      remember: true,
      ...(recovery.options.workspaceId
        ? { workspaceId: recovery.options.workspaceId }
        : {}),
    }).catch(() => undefined);
    if (!result) {
      dispatch({ message: UNAVAILABLE, type: "rejected" });
    } else if (!result.ok) {
      dispatch({
        message: result.problem.status >= 500
          ? UNAVAILABLE
          : signInProblemMessage(result.problem),
        type: "rejected",
      });
    } else if (result.value.status === "mfa-required") {
      dispatch({ type: "mfa-required" });
    } else {
      await confirmMember(recovery);
    }
  },
  async submitMfa(factor: string): Promise<void> {
    const recovery = activeRecovery();
    if (!recovery || dialogState().phase !== "mfa") return;
    dispatch({ type: "submit-mfa" });
    const result = await completeMfa(
      factor.trim(),
      recovery.options.workspaceId,
      true,
    ).catch(() => undefined);
    if (!result) {
      dispatch({ message: UNAVAILABLE, type: "rejected" });
    } else if (result.ok) {
      await confirmMember(recovery);
    } else if (result.problem.code === "mfa_challenge_expired") {
      dispatch({
        message: "This challenge expired. Sign in again to get a new one.",
        type: "restart",
      });
    } else {
      dispatch({
        message: result.problem.status >= 500
          ? UNAVAILABLE
          : mfaProblemMessage(result.problem),
        type: "rejected",
      });
    }
  },
};
