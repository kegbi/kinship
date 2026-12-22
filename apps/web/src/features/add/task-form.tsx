/** Adding a task: what, for whom, and by when. */

import { type SubmitEvent, useLayoutEffect, useRef, useState } from "react";
import {
  createTask,
  type Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { addIcon } from "../../lib/icons.ts";
import { takeFocus, useSaveOnce } from "../../islands/core/index.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { ChoicePicker, drawPerson } from "./choice-picker.tsx";
import type { PersonChoice } from "./contact-draft.ts";
import { type Due, dueInstant } from "./due.ts";
import { DueRow } from "./due-row.tsx";
import { announce, TASK_CHANGED_EVENT } from "./events.ts";
import { FormRow } from "./form-row.tsx";
import { findPeople } from "./options.ts";

export interface TaskStart {
  readonly due?: Due | undefined;
  readonly person?: PersonChoice | undefined;
  readonly title?: string | undefined;
}

export interface TaskFormProps {
  readonly member: Member;
  readonly onCancel: () => void;
  readonly onDirty?: (dirty: boolean) => void;
  readonly onSaved: (task: Task) => void;
  readonly start?: TaskStart | undefined;
}

export function TaskForm(props: TaskFormProps) {
  const { member, start } = props;
  const zone = member.effectiveTimezone;
  const [title, setTitle] = useState(start?.title ?? "");
  const [person, setPerson] = useState(start?.person);
  const [due, setDue] = useState(start?.due);
  const [details, setDetails] = useState<string | undefined>(undefined);
  const [missing, setMissing] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => titleField.current?.focus(), []);
  const saving = useSaveOnce<{ readonly task: Task }>();
  const { locked } = saving;
  const changed = () => props.onDirty?.(true);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim()) {
      setMissing(true);
      titleField.current?.focus();
      return;
    }
    const created = await saving.save((requestId) => {
      const dueAt = dueInstant(due, zone);
      const description = details?.trim();
      const input = {
        ...(description ? { description } : {}),
        ...(dueAt ? { dueAt } : {}),
        ...(person ? { personId: person.id } : {}),
        requestId,
        title: title.trim(),
      };
      return () => createTask(input, member.workspaceId);
    });
    if (!created) return;
    announce(TASK_CHANGED_EVENT, created.task, "Task added.");
    props.onSaved(created.task);
  };

  return (
    <form
      aria-busy={saving.busy || undefined}
      className="contact-form"
      method="post"
      noValidate
      onSubmit={submit}
    >
      <label>
        What needs doing?
        <input
          aria-invalid={missing || undefined}
          disabled={locked}
          maxLength={500}
          name="title"
          onChange={(event) => {
            setTitle(event.currentTarget.value);
            setMissing(false);
            changed();
          }}
          ref={titleField}
          value={title}
        />
      </label>
      <FormRow label="For">
        <ChoicePicker
          addLabel="Choose who"
          chosen={person ? [person] : []}
          disabled={locked}
          draw={drawPerson}
          emptyText="Nobody by that name."
          find={findPeople(member)}
          limit={1}
          onChange={([next]) => {
            setPerson(next);
            changed();
          }}
        />
      </FormRow>
      <DueRow
        disabled={locked}
        onChange={(next) => {
          setDue(next);
          changed();
        }}
        today={todayOf(member)}
        value={due}
      />
      {details === undefined
        ? (
          <div className="contact-extras">
            <button
              className="add-more"
              disabled={locked}
              onClick={() => setDetails("")}
              type="button"
            >
              <Icon path={addIcon} />
              Details
            </button>
          </div>
        )
        : (
          <label>
            Details
            <textarea
              disabled={locked}
              maxLength={10_000}
              name="description"
              onChange={(event) => {
                setDetails(event.currentTarget.value);
                changed();
              }}
              ref={takeFocus}
              rows={3}
              value={details}
            />
          </label>
        )}
      {missing || saving.problem
        ? (
          <p className="problem" role="alert">
            {missing ? "Say what needs doing." : saving.problem}
          </p>
        )
        : null}
      <div className="dialog-actions">
        <Button
          disabled={saving.busy}
          onClick={props.onCancel}
          variant="ghost"
        >
          Cancel
        </Button>
        <Button disabled={saving.busy} type="submit">
          {saving.locked && !saving.busy ? "Try again" : "Add task"}
        </Button>
      </div>
    </form>
  );
}
