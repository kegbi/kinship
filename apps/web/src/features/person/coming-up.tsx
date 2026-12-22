/** What is coming up with a person, day by day, and what is late. */

import { useState } from "react";
import type {
  PersonRail,
  Reminder,
  Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed } from "@/components/ui/states.tsx";
import { addIcon, bellIcon } from "../../lib/icons.ts";
import {
  clockTime,
  dayHead,
  dueAllDay,
  exactTime,
  lateSince,
  shortDate,
} from "../../lib/when.ts";
import { firstLine } from "../../lib/contacts.ts";
import { TaskTick } from "../tasks/task-tick.tsx";
import { type AheadItem, comingUp, isResting } from "./ahead.ts";
import { useHandOver } from "./focus.ts";
import { sectionIsOn, usePerson } from "./person-context.ts";

export function ComingUp() {
  const { archived, firstName, member, person, rail, refresh, today } =
    usePerson();
  // A finished task stays where it was, struck through, until the page is
  // read again, so nothing moves away under the finger.
  const [ticked, setTicked] = useState<
    { readonly of: PersonRail; readonly tasks: readonly Task[] }
  >({ of: rail, tasks: [] });
  const own = ticked.of === rail ? ticked.tasks : [];
  const reminders = rail.reminders.status === "ready"
    ? rail.reminders.value.reminders
    : [];
  const listed = rail.tasks.status === "ready" ? rail.tasks.value.items : [];
  const groups = comingUp({
    dates: rail["important-dates"].status === "ready"
      ? rail["important-dates"].value.dates
      : [],
    deceased: person.isDeceased,
    now: new Date(),
    reminders,
    tasks: listed.map((task) => own.find(({ id }) => id === task.id) ?? task),
    timeZone: member.effectiveTimezone,
  });
  const resting = reminders.filter((reminder) =>
    reminder.follows !== "important-date" && isResting(reminder, today)
  );
  const isMissing = [rail["important-dates"], rail.reminders, rail.tasks]
    .some(({ status }) => status === "unavailable");
  if (archived && groups.length === 0 && !isMissing) return null;
  return (
    <section aria-labelledby="person-ahead" className="section">
      <div className="section-head">
        <h2 id="person-ahead" tabIndex={-1}>Coming up</h2>
        {archived ? null : (
          <div className="person-add">
            {sectionIsOn(person, "tasks")
              ? (
                <button className="add-more" data-add="task" type="button">
                  <Icon path={addIcon} />
                  Task
                </button>
              )
              : null}
            <button className="add-more" data-add="reminder" type="button">
              <Icon path={addIcon} />
              Reminder
            </button>
          </div>
        )}
      </div>
      {isMissing
        ? (
          <Failed onRetry={() => void refresh()}>
            Not everything that is coming up loaded.
          </Failed>
        )
        : groups.length === 0
        ? <p className="quiet">Nothing planned with {firstName}.</p>
        : null}
      {groups.map(({ day, items, late }) => (
        <div className="day" key={late ? "late" : day ?? "none"}>
          <h3>
            {late
              ? "Late"
              : day === undefined
              ? "Some day"
              : day === today
              ? <span className="mark">Today</span>
              : dayHead(day, today, member.locale)}
          </h3>
          <ul>
            {items.map((item) => (
              <AheadRow
                item={item}
                key={item.id}
                onTick={(task) =>
                  setTicked({
                    of: rail,
                    tasks: [...own.filter(({ id }) => id !== task.id), task],
                  })}
              />
            ))}
          </ul>
        </div>
      ))}
      {resting.length > 0
        ? (
          <details className="person-paused">
            <summary>
              {resting.length === 1
                ? "1 paused or past reminder"
                : `${resting.length} paused or past reminders`}
            </summary>
            <ul>
              {resting.map((reminder) => (
                <RestingRow key={reminder.id} reminder={reminder} />
              ))}
            </ul>
          </details>
        )
        : null}
    </section>
  );
}

function RestingRow({ reminder }: { readonly reminder: Reminder }) {
  const { archived, member, open, today } = usePerson();
  const { anchorOn, id, isActive, nextOccurrence, title } = reminder;
  return (
    <li className="item">
      <Icon path={bellIcon} />
      <button
        aria-haspopup="dialog"
        className="item-title item-open"
        disabled={archived}
        onClick={() => open({ id, is: "reminder" })}
        type="button"
      >
        {title}
      </button>
      <span className="item-when">
        {isActive
          ? shortDate(
            nextOccurrence?.occursOn ?? anchorOn,
            today,
            member.locale,
          )
          : "paused"}
      </span>
    </li>
  );
}

function AheadRow(
  { item, onTick }: {
    readonly item: AheadItem;
    readonly onTick: (task: Task) => void;
  },
) {
  const { archived, member, open, today } = usePerson();
  const row = useHandOver<HTMLLIElement>("ahead");
  const lateBy = item.day && item.day < today
    ? lateSince(item.day, today)
    : undefined;
  if (item.is === "date") {
    return (
      <li className="item">
        <Icon path={item.icon} />
        <span className="item-title">{item.title}</span>
        {item.note ? <span className="item-when">{item.note}</span> : null}
      </li>
    );
  }
  const { is } = item;
  const done = is === "task" && item.task.status === "completed";
  const title = is === "task" ? item.task.title : item.reminder.title;
  const about = is === "task"
    ? firstLine(item.task.description).title
    : undefined;
  const dueAt = is === "task"
    ? item.task.dueAt && !dueAllDay(item.task.dueAt, member.effectiveTimezone)
      ? item.task.dueAt
      : undefined
    : item.reminder.nextOccurrence?.deliverAt;
  return (
    <li className="item" ref={row} {...(done ? { "data-done": "" } : {})}>
      {is === "task"
        ? (
          <TaskTick
            disabled={archived}
            done={done}
            id={item.id}
            onChange={onTick}
            title={title}
            workspaceId={member.workspaceId}
          />
        )
        : <Icon path={bellIcon} />}
      <span>
        <button
          aria-haspopup="dialog"
          className="item-title item-open"
          disabled={archived}
          onClick={() =>
            open(
              is === "task"
                ? { is, task: item.task }
                : { id: item.id, is: "reminder" },
            )}
          type="button"
        >
          {title}
        </button>
        {about ? <span className="item-who">{` ${about}`}</span> : null}
      </span>
      {lateBy ? <span className="item-when late">{lateBy}</span> : dueAt
        ? (
          <time
            className={item.late ? "item-when late" : "item-when"}
            dateTime={dueAt}
            title={exactTime(dueAt, member)}
          >
            {is === "task" ? "by " : ""}
            {clockTime(dueAt, member)}
          </time>
        )
        : null}
    </li>
  );
}
