/**
 * The in-place sign-in dialog's state machine (REL-138).
 *
 * One pure reducer owns what the dialog shows: closed, the credentials form,
 * the second-factor form, the two busy states, and the brief state before a
 * different member's page reload. The queue of requests waiting on the dialog
 * (`session-recovery.ts`) and the sign-in calls (`session-sign-in.ts`) only
 * send this reducer events, so the dialog and the page can never disagree
 * about it.
 */

/** Why the dialog opened, as the dialog announces it. */
export const SESSION_ENDED_MESSAGE = "Your session ended — sign in to continue";

export type DialogPhase =
  | "closed"
  | "credentials"
  | "mfa"
  | "reloading"
  | "signing-in"
  | "verifying";

export interface DialogState {
  /** The last attempt's refusal, shown on the form it returned to. */
  readonly error: string | undefined;
  readonly phase: DialogPhase;
}

export type DialogEvent =
  | { readonly type: "cancel" }
  | { readonly type: "different-member" }
  | { readonly type: "lost" }
  | { readonly type: "mfa-required" }
  | { readonly message: string; readonly type: "rejected" }
  | { readonly message: string; readonly type: "restart" }
  | { readonly type: "signed-in" }
  | { readonly type: "submit-credentials" }
  | { readonly type: "submit-mfa" };

export const closedDialog: DialogState = { error: undefined, phase: "closed" };

function at(phase: DialogPhase, error?: string): DialogState {
  return { error, phase };
}

export function sessionDialogReducer(
  state: DialogState,
  event: DialogEvent,
): DialogState {
  const { phase } = state;
  switch (event.type) {
    case "lost":
      return phase === "closed" ? at("credentials") : state;
    case "submit-credentials":
      return phase === "credentials" ? at("signing-in") : state;
    case "mfa-required":
      return phase === "signing-in" ? at("mfa") : state;
    case "submit-mfa":
      return phase === "mfa" ? at("verifying") : state;
    case "rejected":
      if (phase === "signing-in") return at("credentials", event.message);
      return phase === "verifying" ? at("mfa", event.message) : state;
    case "restart":
      return phase === "verifying" || phase === "mfa"
        ? at("credentials", event.message)
        : state;
    case "signed-in":
      return phase === "signing-in" || phase === "verifying"
        ? closedDialog
        : state;
    case "different-member":
      return phase === "signing-in" || phase === "verifying"
        ? at("reloading")
        : state;
    case "cancel":
      return phase === "credentials" || phase === "mfa" ? closedDialog : state;
  }
}
