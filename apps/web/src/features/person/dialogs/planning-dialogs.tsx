/**
 * What the member wants to be told about this person: how often to be in
 * touch, one reminder, one task.
 */

import { useState } from "react";
import {
  createStayInTouchCadence,
  deleteReminder,
  deleteStayInTouchCadence,
  editReminder,
  type Reminder,
  setReminderActive,
  type StayInTouchCadence,
  type Task,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { clockIcon } from "../../../lib/icons.ts";
import { everyWords, sentence } from "../../../lib/when.ts";
import { ChoiceChip, FormRow } from "../../add/form-row.tsx";
import {
  EveryFields,
  NO_COUNT,
  readCount,
  RepeatRow,
  type Rhythm,
  sameRhythm,
  whenProblem,
} from "../../add/repeat-row.tsx";
import { TaskDialog } from "../../tasks/task-dialog.tsx";
import { usePerson, useWrite, type Write } from "../person-context.ts";
import { textOf } from "./fields.tsx";

type Unit = StayInTouchCadence["intervalUnit"];

const RHYTHMS: readonly (readonly [number, Unit])[] = [
  [1, "week"],
  [2, "week"],
  [1, "month"],
  [3, "month"],
  [6, "month"],
  [1, "year"],
];

export function RhythmDialog() {
  const { close, firstName, member: { workspaceId }, personId, rail } =
    usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const cadence = rail.reminders.status === "ready"
    ? rail.reminders.value.cadences.find(({ isActive }) => isActive)
    : undefined;
  const [count, setCount] = useState(String(cadence?.intervalCount ?? 1));
  const [unit, setUnit] = useState<Unit>(cadence?.intervalUnit ?? "month");
  const chosen = RHYTHMS.some(([many, one]) =>
    String(many) === count && one === unit
  );
  const [own, setOwn] = useState(!chosen);

  const save = async () => {
    const intervalCount = readCount(count);
    if (!intervalCount) return refuse(NO_COUNT);
    if (
      cadence?.intervalCount === intervalCount && cadence.intervalUnit === unit
    ) return close();
    const saved = await write((requestId) =>
      createStayInTouchCadence({
        intervalCount,
        intervalUnit: unit,
        personId,
        requestId,
      }, workspaceId)
    );
    if (saved) close("head");
  };

  return (
    <FormDialog
      busy={busy}
      dirty={count !== String(cadence?.intervalCount ?? 1) ||
        unit !== (cadence?.intervalUnit ?? "month")}
      onClose={() => close()}
      onSave={() => void save()}
      problem={problem}
      remove={cadence && {
        detail: `Kinship won’t tell you any more when it is time to reach out.`,
        label: "Stop",
        onRemove: () =>
          void write(() =>
            deleteStayInTouchCadence(
              cadence.id,
              cadence.updatedAt,
              workspaceId,
            )
          ).then((gone) => gone && close("head")),
        question: `Stop keeping an eye on ${firstName}?`,
      }}
      title={`How often do you want to be in touch with ${firstName}?`}
    >
      <div aria-label="How often" className="choices" role="group">
        {RHYTHMS.map(([many, one]) => (
          <ChoiceChip
            key={`${many} ${one}`}
            on={!own && String(many) === count && one === unit}
            onChoose={() => {
              setCount(String(many));
              setUnit(one);
              setOwn(false);
            }}
          >
            {sentence(everyWords(many, one))}
          </ChoiceChip>
        ))}
        <ChoiceChip on={own} onChoose={() => setOwn(true)}>Another</ChoiceChip>
      </div>
      {own
        ? (
          <FormRow label="Every">
            <EveryFields
              count={count}
              onChange={(nextCount, nextUnit) => {
                setCount(nextCount);
                setUnit(nextUnit);
              }}
              unit={unit}
            />
          </FormRow>
        )
        : null}
      <p className="hint">
        The time starts again whenever you write down a call, a message, or a
        meeting.
      </p>
    </FormDialog>
  );
}

export function ReminderDialog({ id }: { readonly id: string }) {
  const { rail } = usePerson();
  const reminder = rail.reminders.status === "ready"
    ? rail.reminders.value.reminders.find((one) => one.id === id)
    : undefined;
  if (!reminder) return null;
  return reminder.follows
    ? <FollowingDialog reminder={reminder} />
    : <OwnReminderDialog reminder={reminder} />;
}

/** Pauses a reminder, or starts it again. */
function useTurning({ id, isActive }: Reminder, write: Write["write"]) {
  const { member: { workspaceId } } = usePerson();
  return {
    turn: () => write(() => setReminderActive(id, !isActive, workspaceId)),
    word: isActive ? "Pause it" : "Start it again",
  };
}

/** One that was made from something else, which says its words and its day. */
function FollowingDialog({ reminder }: { readonly reminder: Reminder }) {
  const { close } = usePerson();
  const { busy, problem, write } = useWrite();
  const { turn, word } = useTurning(reminder, write);
  return (
    <FormDialog
      busy={busy}
      onClose={() => close()}
      onSave={() => void turn().then((saved) => saved && close("ahead"))}
      problem={problem}
      saveLabel={word}
      title={reminder.title}
    >
      <p>
        This reminder came with{" "}
        {reminder.follows === "task" ? "a task" : "a life event"}, and changes
        with it.
      </p>
    </FormDialog>
  );
}

function OwnReminderDialog({ reminder }: { readonly reminder: Reminder }) {
  const { close, member: { effectiveTimezone, workspaceId } } = usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const { turn, word } = useTurning(reminder, write);
  const { id, title, updatedAt } = reminder;
  const day = reminder.nextOccurrence?.occursOn ?? reminder.anchorOn;
  const time = reminder.sendTime.slice(0, 5);
  const before: Rhythm = {
    recurrenceInterval: reminder.recurrenceInterval,
    recurrenceUnit: reminder.recurrenceUnit,
  };
  const [rhythm, setRhythm] = useState<Rhythm | undefined>(before);

  /** Saves what was changed; false when something is wrong with it. */
  const save = async (fields: FormData): Promise<boolean> => {
    const now = {
      at: textOf(fields, "time"),
      on: textOf(fields, "day"),
      title: textOf(fields, "title"),
    };
    const isSame = sameRhythm(before, rhythm);
    const isMoved = now.on !== day || now.at !== time || !isSame;
    const wrong = now.title
      ? isMoved &&
        whenProblem(now.on, now.at, rhythm, effectiveTimezone)
      : "Write what to remind you of.";
    if (wrong) {
      refuse(wrong);
      return false;
    }
    if (!isMoved && now.title === title) return true;
    const saved = await write(() =>
      editReminder(id, {
        // It is counted from the day that is shown, also in a new rhythm.
        ...(now.on === day && isSame ? {} : { anchorOn: now.on }),
        ...(isSame ? {} : rhythm),
        ...(now.at === time ? {} : { sendTime: now.at }),
        ...(now.title === title ? {} : { title: now.title }),
        expectedUpdatedAt: updatedAt,
      }, workspaceId)
    );
    return saved !== undefined;
  };

  return (
    <FormDialog
      busy={busy}
      onClose={() => close()}
      onSave={(fields) =>
        void save(fields).then((saved) => saved && close("ahead"))}
      problem={problem}
      remove={{
        detail: "This can’t be undone.",
        label: "Delete reminder",
        onRemove: () =>
          void write(() => deleteReminder(id, updatedAt, workspaceId))
            .then((gone) => gone && close("ahead")),
        question: `Delete “${title}”?`,
      }}
      title="Edit reminder"
    >
      <label>
        Remind me to
        <input defaultValue={title} maxLength={500} name="title" />
      </label>
      <div className="form-line">
        <label>
          {rhythm?.recurrenceUnit === "none" ? "On" : "Next on"}
          <input defaultValue={day} name="day" type="date" />
        </label>
        <label>
          At
          <input defaultValue={time} name="time" type="time" />
        </label>
      </div>
      <RepeatRow first={before} onChange={setRhythm} />
      <div>
        <button
          className="add-more"
          disabled={busy}
          onClick={(event) =>
            // What was typed is saved with it, not dropped.
            void save(new FormData(event.currentTarget.form!))
              .then(async (saved) => saved && await turn() && close("ahead"))}
          type="button"
        >
          <Icon path={clockIcon} />
          {word}
        </button>
      </div>
    </FormDialog>
  );
}

export function PersonTaskDialog({ task }: { readonly task: Task }) {
  const { close, member, refresh } = usePerson();
  // The page is read first: only then is it known whether its row is gone.
  const done = () => void refresh().then(() => close("ahead"));
  return (
    <TaskDialog
      member={member}
      onClose={() => close()}
      onDeleted={done}
      onSaved={done}
      task={task}
    />
  );
}
