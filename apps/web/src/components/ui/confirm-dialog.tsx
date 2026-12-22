/**
 * The one question before something is lost: what will happen, a red button
 * that names it, and a way out that has the focus first, unless there is
 * something to fill in. It stays open while the answer is on its way and when
 * it failed, so nothing is asked twice.
 */

import { AlertDialog } from "@base-ui/react/alert-dialog";
import type { ReactNode } from "react";
import { useRef } from "react";
import { firstField } from "../../islands/core/take-focus.ts";
import { Button } from "./button.tsx";

export interface ConfirmDialogProps {
  readonly busy?: boolean;
  /** Says what cannot be undone, or what stays. */
  readonly children?: ReactNode;
  /** Names the act: "Delete note", never "OK". */
  readonly confirmLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly open: boolean;
  /** Why the last try failed. */
  readonly problem?: string | undefined;
  readonly title: string;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLDivElement>(null);
  return (
    <AlertDialog.Root
      onOpenChange={(open) => {
        if (!open && !props.busy) props.onCancel();
      }}
      open={props.open}
    >
      <AlertDialog.Portal>
        {/* It lies over a dialog as well, when that is what it asks about. */}
        <AlertDialog.Backdrop className="dialog-veil" forceRender />
        <AlertDialog.Popup
          className="dialog"
          initialFocus={() => firstField(question.current) ?? cancel.current}
          ref={question}
        >
          <AlertDialog.Title className="dialog-title">
            {props.title}
          </AlertDialog.Title>
          {props.children
            ? (
              <AlertDialog.Description
                className="mt-2 text-muted-foreground"
                render={<div />}
              >
                {props.children}
              </AlertDialog.Description>
            )
            : null}
          {props.problem
            ? <p className="problem mt-3" role="alert">{props.problem}</p>
            : null}
          <div className="dialog-actions">
            <Button
              disabled={props.busy === true}
              focusableWhenDisabled
              onClick={props.onCancel}
              ref={cancel}
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              aria-busy={props.busy === true}
              disabled={props.busy === true}
              // It keeps the focus, to be pressed again when the act failed.
              focusableWhenDisabled
              onClick={props.onConfirm}
              variant="destructive"
            >
              {props.confirmLabel}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
