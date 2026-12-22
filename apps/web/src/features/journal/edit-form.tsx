/**
 * Changing an entry where it stands. Escape or Cancel leaves it, asking first
 * when something was changed, and what could not be saved stays as typed with
 * the reason beside it.
 */

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { useDocumentEvent } from "../../islands/core/document-event.ts";
import { useUnsavedGuard } from "../../islands/core/unsaved.ts";

export function EditForm(
  props: {
    readonly busy: boolean;
    readonly children: ReactNode;
    /** What stands beside the buttons. */
    readonly end: ReactNode;
    /** What is edited, for who cannot see where the form stands. */
    readonly label: string;
    readonly onClose: () => void;
    readonly onSave: (fields: FormData) => void;
    readonly problem: string;
  },
) {
  const [asking, setAsking] = useState(false);
  const changed = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  useUnsavedGuard(changed);
  useEffect(() => {
    form.current?.querySelector("textarea")?.focus();
  }, []);
  const cancel = () => {
    if (props.busy) return;
    if (changed.current) setAsking(true);
    else props.onClose();
  };
  useDocumentEvent<KeyboardEvent>("keydown", (event) => {
    const inside = form.current?.contains(event.target as Node);
    if (inside && event.key === "Escape") cancel();
  });
  return (
    <>
      <form
        aria-busy={props.busy || undefined}
        aria-label={props.label}
        className="writing"
        method="post"
        noValidate
        onChange={() => {
          changed.current = true;
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (!props.busy) props.onSave(new FormData(event.currentTarget));
        }}
        ref={form}
      >
        {props.children}
        {props.problem
          ? <p className="problem" role="alert">{props.problem}</p>
          : null}
        <div className="writing-end">
          {props.end}
          <Button
            disabled={props.busy}
            onClick={cancel}
            type="button"
            variant="ghost"
          >
            Cancel
          </Button>
          {/* Not `disabled`, which would lose the focus when saving fails. */}
          <Button aria-disabled={props.busy} type="submit">Save</Button>
        </div>
      </form>
      <ConfirmDialog
        confirmLabel="Discard"
        onCancel={() => setAsking(false)}
        onConfirm={props.onClose}
        open={asking}
        title="Discard what you changed?"
      >
        It isn’t saved yet.
      </ConfirmDialog>
    </>
  );
}
