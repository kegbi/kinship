/**
 * The page's one in-place sign-in dialog (REL-138): why it opened, the email
 * and the password, then the code.
 *
 * `session-recovery.ts` decides when it opens; this island only draws its
 * state and calls the actions in `session-sign-in.ts`. A press beside it does
 * not close it. Escape, the cross, and Cancel do, and leave each waiting
 * request with its first answer; the focus returns to what held it, so a form
 * underneath is as it was.
 */

import { type FormEvent, useEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHead,
} from "@/components/ui/dialog.tsx";
import { sessionDialog } from "./session-sign-in.ts";

export const SESSION_DIALOG_ISLAND = "session-dialog";

function field(form: HTMLFormElement, name: string): string {
  return String(new FormData(form).get(name) ?? "");
}

export function SessionDialog() {
  const { error, phase } = useSyncExternalStore(
    sessionDialog.subscribe,
    sessionDialog.getState,
  );
  const email = useRef<HTMLInputElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const busy = phase === "signing-in" || phase === "verifying";
  const askingCode = phase === "mfa" || phase === "verifying";

  // The code as its step appears, and what was refused after a refusal.
  useEffect(() => {
    if (phase === "mfa" || error) secret.current?.focus();
  }, [error, phase]);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    void (askingCode
      ? sessionDialog.submitMfa(field(form, "factor"))
      : sessionDialog.submitCredentials({
        email: field(form, "email").trim().toLowerCase(),
        password: field(form, "password"),
      }));
  };

  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) sessionDialog.cancel();
      }}
      open={phase !== "closed"}
    >
      <DialogContent id="session-dialog" initialFocus={email}>
        <DialogHead title="Sign in again" />
        {phase === "reloading"
          ? <p role="status">That is another account. Opening it…</p>
          : (
            <form
              aria-busy={busy || undefined}
              className="form"
              method="post"
              noValidate
              onSubmit={submit}
            >
              <DialogDescription>
                You were signed out. What you typed on this page is still here.
              </DialogDescription>
              {error ? <p className="problem" role="alert">{error}</p> : null}
              {askingCode
                ? (
                  <label key="code">
                    Code
                    <input
                      autoComplete="one-time-code"
                      disabled={busy}
                      maxLength={128}
                      name="factor"
                      ref={secret}
                      required
                    />
                    <span className="hint">
                      From your authenticator app, or a recovery code you
                      haven’t used.
                    </span>
                  </label>
                )
                : (
                  <>
                    <label>
                      Email
                      <input
                        autoComplete="username"
                        defaultValue={sessionDialog.getEmail()}
                        disabled={busy}
                        name="email"
                        ref={email}
                        required
                        type="email"
                      />
                    </label>
                    <label>
                      Password
                      <input
                        autoComplete="current-password"
                        disabled={busy}
                        name="password"
                        ref={secret}
                        required
                        type="password"
                      />
                    </label>
                  </>
                )}
              <div className="dialog-actions">
                <Button
                  disabled={busy}
                  onClick={() => sessionDialog.cancel()}
                  type="button"
                  variant="ghost"
                >
                  Cancel
                </Button>
                <Button disabled={busy} type="submit">
                  {askingCode ? "Continue" : "Sign in"}
                </Button>
              </div>
            </form>
          )}
      </DialogContent>
    </Dialog>
  );
}
