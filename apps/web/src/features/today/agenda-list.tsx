/**
 * The agenda: what is late, each of the next days that holds something, and
 * the rest of the month in one line. A task is finished where it stands; a
 * reminder that never arrived is ended here, because nowhere else can.
 */

import { type ReactNode, useState } from "react";
import {
  acknowledgeReminderOccurrence,
  type Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { settle, toast } from "../../islands/core/index.ts";
import { addIcon } from "../../lib/icons.ts";
import type { Member } from "../../lib/member.ts";
import {
  dayHead,
  daysBetween,
  exactTime,
  shortDate,
  weekdayDate,
} from "../../lib/when.ts";
import { TaskTick } from "../tasks/task-tick.tsx";
import { type Agenda, type AgendaRow, laterWords } from "./agenda.ts";

/** What is late can be a long list; the first ones say enough. */
const FIRST_LATE = 6;
/** How much of the rest of the month fits its line. */
const FIRST_LATER = 3;

export interface AgendaListProps {
  readonly agenda: Agenda;
  /** The tasks that were ticked since the agenda was read. */
  readonly done: ReadonlySet<string>;
  readonly member: Member;
  /** A reminder was ended; it is not in the agenda any more. */
  readonly onDismissed: () => void;
  readonly onTask: (task: Task) => void;
  readonly today: string;
}

export function AgendaList(props: AgendaListProps) {
  const { agenda, member, today } = props;
  const [allLate, setAllLate] = useState(false);
  const rows = (list: readonly AgendaRow[]) =>
    list.map((row) => (
      <Row key={`${row.item.kind}-${row.item.id}`} row={row} {...props} />
    ));
  const late = allLate ? agenda.late : agenda.late.slice(0, FIRST_LATE);
  const moreLate = agenda.late.length - late.length;
  if (
    agenda.late.length + agenda.days.length + agenda.later.length === 0
  ) return <NothingPlanned />;
  return (
    <>
      {late.length > 0
        ? (
          <Day head="Late">
            <ul>{rows(late)}</ul>
            {moreLate > 0
              ? (
                <button
                  className="text-link today-more"
                  onClick={() => setAllLate(true)}
                  type="button"
                >
                  {moreLate} more
                </button>
              )
              : agenda.lateCut
              ? (
                <a className="text-link today-more" href="/app/tasks">
                  All tasks
                </a>
              )
              : null}
          </Day>
        )
        : null}
      {agenda.days.map(({ day, rows: list }) => (
        <Day
          head={day === today
            ? <span className="mark">Today</span>
            : dayHead(day, today, member.locale)}
          key={day}
          note={daysBetween(today, day) === 1
            ? weekdayDate(day, member.locale)
            : undefined}
        >
          <ul>{rows(list)}</ul>
        </Day>
      ))}
      {agenda.later.length > 0 ? <Later {...props} /> : null}
    </>
  );
}

function Day(
  { children, head, note }: {
    readonly children: ReactNode;
    readonly head: ReactNode;
    readonly note?: string | undefined;
  },
) {
  return (
    <div className="day">
      <h3>
        {head}
        {note ? <small>{note}</small> : null}
      </h3>
      <div>{children}</div>
    </div>
  );
}

function Later(props: AgendaListProps) {
  const { agenda: { later }, member, today } = props;
  const [open, setOpen] = useState(false);
  const first = later.slice(0, FIRST_LATER);
  const more = later.length - first.length;
  return (
    <Day head="Later" note="next 30 days">
      {open
        ? (
          <ul>
            {later.map((row) => (
              <Row
                key={`${row.item.kind}-${row.item.id}`}
                row={{
                  ...row,
                  when: {
                    late: false,
                    words: shortDate(row.day, today, member.locale),
                  },
                }}
                {...props}
              />
            ))}
          </ul>
        )
        : (
          <p className="today-later">
            {first.map((row, index) => (
              <span key={`${row.item.kind}-${row.item.id}`}>
                {row.href
                  ? <a href={row.href}>{laterWords(row, today, member)}</a>
                  : laterWords(row, today, member)}
                {index < first.length - 1 || more > 0 ? "\u00a0· " : null}
              </span>
            ))}
            {more > 0
              ? (
                <button
                  className="text-link"
                  onClick={() => setOpen(true)}
                  type="button"
                >
                  {more} more
                </button>
              )
              : null}
          </p>
        )}
    </Day>
  );
}

function Row(
  { done, member, onDismissed, onTask, row }: AgendaListProps & {
    readonly row: AgendaRow;
  },
) {
  const { href, icon, item, person, title, undelivered, when } = row;
  const isDone = done.has(item.id);
  return (
    <li className="item" {...(isDone ? { "data-done": "" } : {})}>
      {icon ? <Icon path={icon} /> : (
        <TaskTick
          done={isDone}
          id={item.id}
          onChange={onTask}
          title={title}
          workspaceId={member.workspaceId}
        />
      )}
      <span className="today-what">
        {href
          ? <a className="item-title" href={href}>{title}</a>
          : <span className="item-title">{title}</span>}
        {person
          ? (
            <>
              {" "}
              {item.person?.unavailable
                ? <span className="item-who">{person.name}</span>
                : <a className="item-who" href={person.href}>{person.name}</a>}
            </>
          )
          : null}
      </span>
      {when && !isDone
        ? (
          <span
            className={when.late ? "item-when late" : "item-when"}
            title={"occursOn" in item && item.kind !== "reminder"
              ? undefined
              : exactTime(item.dueAt, member)}
          >
            {when.words}
            {undelivered
              ? (
                <Dismiss
                  id={item.id}
                  member={member}
                  onDismissed={onDismissed}
                  title={title}
                />
              )
              : null}
          </span>
        )
        : null}
    </li>
  );
}

function Dismiss(
  { id, member, onDismissed, title }: {
    readonly id: string;
    readonly member: Member;
    readonly onDismissed: () => void;
    readonly title: string;
  },
) {
  const [busy, setBusy] = useState(false);
  const dismiss = async () => {
    setBusy(true);
    const answer = await settle(() =>
      acknowledgeReminderOccurrence(id, member.workspaceId)
    );
    setBusy(false);
    if (answer.status === "ready") return onDismissed();
    toast(
      answer.problem?.detail ??
        "That didn’t go through. Check your connection and try again.",
      "error",
    );
  };
  return (
    <button
      aria-label={`Dismiss: ${title}`}
      className="text-link today-dismiss"
      disabled={busy}
      onClick={() => void dismiss()}
      type="button"
    >
      Dismiss
    </button>
  );
}

function NothingPlanned() {
  return (
    <div className="today-nothing">
      <p className="quiet">Nothing is planned for the next 30 days.</p>
      <div className="choices">
        <button className="add-more" data-add="task" type="button">
          <Icon path={addIcon} />
          Task
        </button>
        <button className="add-more" data-add="reminder" type="button">
          <Icon path={addIcon} />
          Reminder
        </button>
      </div>
    </div>
  );
}
