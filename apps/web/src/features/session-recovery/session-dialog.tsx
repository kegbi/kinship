/**
 * The page's one in-place sign-in dialog (REL-138).
 *
 * `session-recovery.ts` decides when it opens; this island only draws its
 * state and calls the actions in `session-sign-in.ts`. It is a modal Base UI
 * dialog, so focus is trapped inside, the title names it, and its description
 * — "Your session ended — sign in to continue" — is what a screen reader reads
 * on open. A refusal shows in an alert, and Escape or Cancel closes it, leaving each
 * waiting request with its original error. Focus returns to what held it
 * before, so the form the member was typing in is untouched.
 */

import { type FormEvent, useSyncExternalStore } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  buttonVariants,
  formActionsVariants,
} from "@/components/ui/variants.ts";
import { SESSION_ENDED_MESSAGE } from "./session-dialog-state.ts";
import { sessionDialog } from "./session-sign-in.ts";

export const SESSION_DIALOG_ISLAND = "session-dialog";

function field(form: HTMLFormElement, name: string): string {
  return String(new FormData(form).get(name) ?? "");
}

/** The second-factor field takes focus as its step appears. */
function focusOnMount(input: HTMLInputElement | null): void {
  input?.focus();
}

export function SessionDialog() {
  const state = useSyncExternalStore(
    sessionDialog.subscribe,
    sessionDialog.getState,
  );
  const busy = state.phase === "signing-in" || state.phase === "verifying" ||
    state.phase === "reloading";
  const askingFactor = state.phase === "mfa" || state.phase === "verifying";

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    if (askingFactor) {
      void sessionDialog.submitMfa(field(form, "factor"));
      return;
    }
    void sessionDialog.submitCredentials({
      email: field(form, "email").trim().toLowerCase(),
      password: field(form, "password"),
    });
  };

  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next) sessionDialog.cancel();
      }}
      open={state.phase !== "closed"}
    >
      <DialogContent className="session-dialog" id="session-dialog">
        <DialogTitle>Sign in again</DialogTitle>
        <DialogDescription>{SESSION_ENDED_MESSAGE}</DialogDescription>
        {state.phase === "reloading"
          ? <p role="status">Switching to the account you signed in with…</p>
          : (
            <form
              aria-busy={busy || undefined}
              method="post"
              noValidate
              onSubmit={submit}
            >
              {askingFactor
                ? (
                  <>
                    <label htmlFor="session-dialog-factor">
                      Authenticator or recovery code
                    </label>
                    <Input
                      autoComplete="one-time-code"
                      disabled={busy}
                      id="session-dialog-factor"
                      maxLength={128}
                      name="factor"
                      ref={focusOnMount}
                      required
                    />
                  </>
                )
                : (
                  <>
                    <label htmlFor="session-dialog-email">Email address</label>
                    <Input
                      autoComplete="username"
                      defaultValue={sessionDialog.getEmail()}
                      disabled={busy}
                      id="session-dialog-email"
                      name="email"
                      required
                      type="email"
                    />
                    <label htmlFor="session-dialog-password">Password</label>
                    <Input
                      autoComplete="current-password"
                      disabled={busy}
                      id="session-dialog-password"
                      name="password"
                      required
                      type="password"
                    />
                  </>
                )}
              {state.error ? <p role="alert">{state.error}</p> : null}
              <div className={formActionsVariants()}>
                <button
                  className={buttonVariants()}
                  disabled={busy}
                  type="submit"
                >
                  {askingFactor ? "Continue securely" : "Sign in"}
                </button>
                <button
                  className={buttonVariants()}
                  disabled={busy}
                  onClick={() => sessionDialog.cancel()}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
      </DialogContent>
    </Dialog>
  );
}
