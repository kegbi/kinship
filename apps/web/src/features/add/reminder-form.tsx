/** Adding a reminder: about whom, what, on which day, and how often again. */

import { type SubmitEvent, useLayoutEffect, useRef, useState } from "react";
import {
  createReminder,
  type Reminder,
  type ReminderCreateInput,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { useSaveOnce } from "../../islands/core/index.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { addDays } from "../../lib/when.ts";
import { ChoicePicker, drawPerson } from "./choice-picker.tsx";
import type { PersonChoice } from "./contact-draft.ts";
import { announce, REMINDER_CHANGED_EVENT } from "./events.ts";
import { FormRow } from "./form-row.tsx";
import { findPeople } from "./options.ts";
import { ONCE, RepeatRow, type Rhythm, whenProblem } from "./repeat-row.tsx";

export interface ReminderFormProps {
  readonly member: Member;
  readonly onCancel: () => void;
  readonly onDirty?: (dirty: boolean) => void;
  readonly onSaved: (reminder: Reminder) => void;
  readonly person?: PersonChoice | undefined;
}

export function ReminderForm(props: ReminderFormProps) {
  const { member } = props;
  const today = todayOf(member);
  const [person, setPerson] = useState(props.person);
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(() => addDays(today, 1));
  const [time, setTime] = useState("09:00");
  const [rhythm, setRhythm] = useState<Rhythm | undefined>(ONCE);
  const [missing, setMissing] = useState("");
  const titleField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => titleField.current?.focus(), []);
  const dayField = useRef<HTMLInputElement>(null);
  const saving = useSaveOnce<{ readonly reminder: Reminder }>();
  const { locked } = saving;
  const changed = () => {
    setMissing("");
    props.onDirty?.(true);
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!locked) {
      if (!person) return setMissing("Choose who it is about.");
      if (!title.trim()) {
        setMissing("Say what to remind you of.");
        return titleField.current?.focus();
      }
      const wrong = whenProblem(day, time, rhythm, member.effectiveTimezone);
      if (wrong) {
        setMissing(wrong);
        return rhythm ? dayField.current?.focus() : undefined;
      }
    }
    if (!person || !rhythm) return;
    const created = await saving.save((requestId) => {
      const input: ReminderCreateInput = {
        anchorOn: day,
        personId: person.id,
        ...rhythm,
        requestId,
        sendTime: time,
        title: title.trim(),
      };
      return () => createReminder(input, member.workspaceId);
    });
    if (!created) return;
    announce(
      REMINDER_CHANGED_EVENT,
      { personId: person.id },
      "Reminder added.",
    );
    props.onSaved(created.reminder);
  };

  return (
    <form
      aria-busy={saving.busy || undefined}
      className="contact-form"
      method="post"
      noValidate
      onSubmit={submit}
    >
      <FormRow label="About">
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
      <label>
        Remind me to
        <input
          disabled={locked}
          maxLength={500}
          name="title"
          onChange={(event) => {
            setTitle(event.currentTarget.value);
            changed();
          }}
          ref={titleField}
          value={title}
        />
      </label>
      <div className="form-line">
        <label>
          On
          <input
            disabled={locked}
            name="day"
            onChange={(event) => {
              setDay(event.currentTarget.value);
              changed();
            }}
            ref={dayField}
            type="date"
            value={day}
          />
        </label>
        <label>
          At
          <input
            disabled={locked}
            name="time"
            onChange={(event) => {
              setTime(event.currentTarget.value);
              changed();
            }}
            type="time"
            value={time}
          />
        </label>
      </div>
      <RepeatRow
        disabled={locked}
        onChange={(next) => {
          setRhythm(next);
          changed();
        }}
      />
      {missing || saving.problem
        ? <p className="problem" role="alert">{missing || saving.problem}</p>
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
          {saving.locked && !saving.busy ? "Try again" : "Add reminder"}
        </Button>
      </div>
    </form>
  );
}
