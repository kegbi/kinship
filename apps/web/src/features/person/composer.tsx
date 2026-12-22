/** The field above the history, once something is being written in it. */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { useUnsavedGuard } from "../../islands/core/unsaved.ts";
import { ContactForm } from "../add/contact-form.tsx";
import type { ContactKind } from "../add/openers.ts";
import { TaskForm, type TaskStart } from "../add/task-form.tsx";
import { usePerson } from "./person-context.ts";

export function Composer(
  props: { readonly kind: ContactKind; readonly onClose: () => void },
) {
  const { member, name, person, personId } = usePerson();
  const [asking, setAsking] = useState(false);
  // What was to follow, when only that did not go through.
  const [task, setTask] = useState<TaskStart | undefined>();
  const dirty = useRef(false);
  const frame = useRef<HTMLDivElement>(null);
  useUnsavedGuard(dirty);
  const about = {
    id: personId,
    name,
    ...(person.avatar ? { avatar: person.avatar } : {}),
  };
  const close = () => {
    const parent = frame.current?.parentElement;
    flushSync(props.onClose);
    parent?.querySelector<HTMLElement>("[data-composer] button")?.focus();
  };
  useEffect(() => {
    // The whole form is in view, not only the field that has the focus.
    frame.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const form = {
    member,
    onCancel: () => dirty.current ? setAsking(true) : close(),
    onDirty: (value: boolean) => {
      dirty.current = value;
    },
    onSaved: close,
  };
  return (
    <div className="composer" ref={frame}>
      {task
        ? (
          <>
            <p className="problem mb-4" role="alert">
              What you wrote is saved, but this task is not yet.
            </p>
            <TaskForm {...form} start={task} />
          </>
        )
        : (
          <ContactForm
            {...form}
            about={about}
            onTaskFailed={setTask}
            start={{ kind: props.kind, people: [about] }}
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
    </div>
  );
}
