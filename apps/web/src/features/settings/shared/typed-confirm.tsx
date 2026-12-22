/**
 * The question before a workspace or an account is gone: what happens, the
 * words to type exactly, and the current password once signing in was too
 * long ago (REL-137). A refusal leaves what was typed where it is.
 */

import { type ReactNode, useRef } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { enteredPassword } from "./reauthentication.ts";
import { StepUpPassword } from "./step-up-password.tsx";

export interface TypedAnswer {
  readonly confirmation: string;
  readonly password?: string;
}

export function TypedConfirm(
  props: {
    readonly busy: boolean;
    readonly children: ReactNode;
    readonly confirmLabel: string;
    readonly onCancel: () => void;
    readonly onConfirm: (answer: TypedAnswer) => void;
    readonly open: boolean;
    readonly passwordRequired: boolean;
    /** What must be typed, as the server will compare it. */
    readonly phrase: string;
    readonly problem: string;
    readonly title: string;
  },
) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <ConfirmDialog
      busy={props.busy}
      confirmLabel={props.confirmLabel}
      onCancel={props.onCancel}
      onConfirm={() => form.current?.requestSubmit()}
      open={props.open}
      problem={props.problem || undefined}
      title={props.title}
    >
      {props.children}
      <form
        className="form mt-4 text-foreground"
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (props.busy) return;
          const data = new FormData(event.currentTarget);
          props.onConfirm({
            confirmation: data.get("confirmation") as string,
            ...enteredPassword(event.currentTarget),
          });
        }}
        ref={form}
      >
        <label>
          <span>
            Type <code>{props.phrase}</code> to confirm
          </span>
          <input
            autoComplete="off"
            maxLength={300}
            name="confirmation"
            required
          />
        </label>
        <StepUpPassword required={props.passwordRequired} />
      </form>
    </ConfirmDialog>
  );
}
