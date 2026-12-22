/**
 * Changing one thing: its fields, Save, Cancel, and, for something that can
 * go, a Delete that asks first. Closing it by any way asks before it drops
 * words that are not saved, and a save that did not go through leaves them as
 * they are with the reason beside them.
 */

import { type ReactNode, useEffect, useRef, useState } from "react";
import { firstField } from "../../islands/core/take-focus.ts";
import { useUnsavedGuard } from "../../islands/core/unsaved.ts";
import { Button } from "./button.tsx";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { Dialog, DialogContent, DialogHead } from "./dialog.tsx";

/** What can be deleted from the dialog, and what is asked before it is. */
export interface FormDialogRemoval {
  /** Says what cannot be undone, or what stays. */
  readonly detail?: ReactNode;
  /** Names the act: "Delete note". */
  readonly label: string;
  readonly onRemove: () => void;
  /** "Delete this note?" */
  readonly question: string;
}

export interface FormDialogProps {
  readonly busy?: boolean;
  readonly children: ReactNode;
  /** Saving is what cannot be undone, so its button is the red one. */
  readonly destructive?: boolean;
  /** Something changed that no field of the form holds. */
  readonly dirty?: boolean;
  readonly onClose: () => void;
  /** The form's fields, by name, once Save is pressed. */
  readonly onSave: (fields: FormData) => void;
  readonly problem?: string | undefined;
  readonly remove?: FormDialogRemoval | undefined;
  readonly saveLabel?: string;
  readonly title: string;
}

export function FormDialog(props: FormDialogProps) {
  const { busy = false, remove } = props;
  const touched = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const [asking, setAsking] = useState<"discard" | "remove" | undefined>();
  useUnsavedGuard(touched);
  useEffect(() => {
    if (props.dirty) touched.current = true;
  }, [props.dirty]);
  const close = () => {
    if (busy) return;
    if (touched.current) setAsking("discard");
    else props.onClose();
  };
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) close();
      }}
      open
    >
      <DialogContent initialFocus={() => firstField(form.current) ?? true}>
        <DialogHead title={props.title} />
        <form
          aria-busy={busy || undefined}
          className="form"
          method="post"
          noValidate
          ref={form}
          onChange={(event) => {
            // What is typed to find somebody is no change; choosing them is,
            // and `dirty` says so.
            const typed = event.target as Element;
            if (typed.getAttribute("role") !== "combobox") {
              touched.current = true;
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            // A form inside a dialog must not also submit one around it.
            event.stopPropagation();
            if (!busy) props.onSave(new FormData(event.currentTarget));
          }}
        >
          {props.children}
          {props.problem && asking !== "remove"
            ? <p className="problem" role="alert">{props.problem}</p>
            : null}
          <div className="dialog-actions">
            {remove
              ? (
                <Button
                  className="dialog-remove"
                  disabled={busy}
                  focusableWhenDisabled
                  onClick={() => setAsking("remove")}
                  type="button"
                  variant="ghost"
                >
                  {remove.label}
                </Button>
              )
              : null}
            <Button
              disabled={busy}
              focusableWhenDisabled
              onClick={close}
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              disabled={busy}
              // It keeps the focus, to be pressed again when saving failed.
              focusableWhenDisabled
              type="submit"
              variant={props.destructive ? "destructive" : "default"}
            >
              {props.saveLabel ?? "Save"}
            </Button>
          </div>
        </form>
        <ConfirmDialog
          confirmLabel="Discard"
          onCancel={() => setAsking(undefined)}
          onConfirm={() => {
            touched.current = false;
            props.onClose();
          }}
          open={asking === "discard"}
          title="Discard what you changed?"
        >
          It isn’t saved yet.
        </ConfirmDialog>
        {remove
          ? (
            <ConfirmDialog
              busy={busy}
              confirmLabel={remove.label}
              onCancel={() => setAsking(undefined)}
              onConfirm={remove.onRemove}
              open={asking === "remove"}
              problem={props.problem}
              title={remove.question}
            >
              {remove.detail}
            </ConfirmDialog>
          )
          : null}
      </DialogContent>
    </Dialog>
  );
}
