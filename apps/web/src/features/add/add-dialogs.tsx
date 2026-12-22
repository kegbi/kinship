/**
 * Adding something from anywhere: one dialog that holds the contact, the task,
 * or the reminder form a `data-add` button asked for.
 *
 * The shell loads this on the first press of such a button (FER-01) and passes
 * that button in, so the dialog opens by itself once it is ready; later
 * presses are caught here, also on buttons drawn after it loaded. Words that
 * are not saved yet are never dropped without a question, and a workspace
 * switch waits for them.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { Dialog, DialogContent, DialogHead } from "@/components/ui/dialog.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { useMember } from "../../islands/core/index.ts";
import { WORKSPACE_CHANGE_REQUEST_EVENT } from "../../lib/workspace-context.ts";
import { ContactForm } from "./contact-form.tsx";
import { type AddRequest, addRequest, openerOf } from "./openers.ts";
import { ReminderForm } from "./reminder-form.tsx";
import { TaskForm, type TaskStart } from "./task-form.tsx";

type Open = Omit<AddRequest, "opener"> & {
  /** Set when a saved contact's follow-up task still has to be added. */
  readonly task?: TaskStart;
  readonly tick: number;
};

const TITLES = {
  contact: "Log contact",
  reminder: "New reminder",
  task: "New task",
} as const;

/** Where the focus returns: a button inside a closed menu is not reachable. */
function returnTarget(opener: HTMLElement | undefined): HTMLElement | false {
  if (!opener?.isConnected) return false;
  const menu = opener.closest<HTMLElement>(".menu[hidden]");
  if (!menu) return opener;
  return document.querySelector<HTMLElement>(
    `[aria-controls="${CSS.escape(menu.id)}"]`,
  ) ?? false;
}

export function AddDialogs(props: { readonly opener?: HTMLButtonElement }) {
  const member = useMember();
  const [open, setOpen] = useState<Open | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const dirty = useRef(false);
  const opener = useRef<HTMLButtonElement | undefined>(undefined);
  const tick = useRef(0);

  const show = useEffectEvent((request: AddRequest) => {
    if (open) return;
    opener.current = request.opener;
    dirty.current = false;
    tick.current += 1;
    setOpen({
      form: request.form,
      kind: request.kind,
      person: request.person,
      tick: tick.current,
    });
  });

  const [first] = useState(() => props.opener);
  useEffect(() => {
    if (first) show(addRequest(first));
    const press = (event: MouseEvent) => {
      const button = openerOf(event.target);
      if (button) show(addRequest(button));
    };
    const guard = (event: Event) => {
      if (dirty.current) event.preventDefault();
    };
    document.addEventListener("click", press);
    globalThis.addEventListener(WORKSPACE_CHANGE_REQUEST_EVENT, guard);
    return () => {
      document.removeEventListener("click", press);
      globalThis.removeEventListener(WORKSPACE_CHANGE_REQUEST_EVENT, guard);
    };
  }, [first]);

  const close = () => {
    dirty.current = false;
    setAsking(false);
    setOpen(undefined);
  };
  const askToClose = () => {
    if (dirty.current) setAsking(true);
    else close();
  };
  const onDirty = (value: boolean) => {
    dirty.current = value;
  };

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) askToClose();
      }}
      open={open !== undefined}
    >
      <DialogContent finalFocus={() => returnTarget(opener.current)}>
        {open ? <DialogHead title={TITLES[open.form]} /> : null}
        {open?.task
          ? (
            <p className="problem mb-4" role="alert">
              What you wrote is saved, but this task is not yet.
            </p>
          )
          : null}
        {!open
          ? null
          : member === "failed"
          ? <Failed>This didn’t load. Close it and try again.</Failed>
          : !member
          ? <Loading />
          : open.form === "task"
          ? (
            <TaskForm
              key={open.tick}
              member={member}
              onCancel={askToClose}
              onDirty={onDirty}
              onSaved={close}
              start={open.task ?? { person: open.person }}
            />
          )
          : open.form === "reminder"
          ? (
            <ReminderForm
              key={open.tick}
              member={member}
              onCancel={askToClose}
              onDirty={onDirty}
              onSaved={close}
              person={open.person}
            />
          )
          : (
            <ContactForm
              key={open.tick}
              member={member}
              onCancel={askToClose}
              onDirty={onDirty}
              onSaved={close}
              onTaskFailed={(task) => {
                tick.current += 1;
                setOpen({ form: "task", task, tick: tick.current });
              }}
              start={{
                kind: open.kind,
                people: open.person ? [open.person] : [],
              }}
            />
          )}
        <ConfirmDialog
          confirmLabel="Discard"
          onCancel={() => setAsking(false)}
          onConfirm={close}
          open={asking}
          title="Discard what you wrote?"
        >
          It isn’t saved yet.
        </ConfirmDialog>
      </DialogContent>
    </Dialog>
  );
}
