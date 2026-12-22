/**
 * What is coming up with one person, on one line of time: their open tasks,
 * the reminders a member set, and the days that come round again.
 */

import type {
  ImportantDate,
  Reminder,
  Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { addDays, dayOf } from "../../lib/when.ts";
import { anniversary, DATE_ICONS, nextTime } from "./dates.ts";

/** How far ahead a birthday is worth a line. */
const DATES_AHEAD_DAYS = 60;

export type AheadItem =
  & {
    /** The day it is on; what is from before today stands under "Late". */
    readonly day?: string;
    readonly id: string;
    /** Its time has passed, be it an hour ago. */
    readonly late: boolean;
  }
  & (
    | {
      readonly icon: string;
      readonly is: "date";
      readonly note?: string;
      readonly title: string;
    }
    | { readonly is: "reminder"; readonly reminder: Reminder }
    | { readonly is: "task"; readonly task: Task }
  );

export interface AheadGroup {
  /** Absent for what is late, and for what has no day. */
  readonly day?: string;
  readonly items: readonly AheadItem[];
  readonly late: boolean;
}

export interface AheadInput {
  readonly dates: readonly ImportantDate[];
  readonly deceased: boolean;
  readonly now: Date;
  readonly reminders: readonly Reminder[];
  readonly tasks: readonly Task[];
  readonly timeZone: string;
}

/** Whether a reminder has nothing more to say: it is paused, or it was said. */
export function isResting(
  { isActive, nextOccurrence: next }: Reminder,
  today: string,
): boolean {
  return !isActive || !next || next.status === "sent" && next.occursOn < today;
}

export function comingUp(input: AheadInput): readonly AheadGroup[] {
  const { now, timeZone } = input;
  const today = dayOf(now, timeZone);
  const horizon = addDays(today, DATES_AHEAD_DAYS);
  const items: AheadItem[] = [];
  for (const date of input.dates) {
    // Nobody turns a year older after they died.
    if (input.deceased && date.kind === "birthday") continue;
    const day = nextTime(date, today);
    if (!day || day > horizon) continue;
    items.push({
      day,
      icon: DATE_ICONS[date.kind],
      id: date.id,
      is: "date",
      late: false,
      ...anniversary(date, day),
    });
  }
  for (const reminder of input.reminders) {
    // The date it follows already stands here.
    if (reminder.follows === "important-date") continue;
    if (isResting(reminder, today)) continue;
    const day = reminder.nextOccurrence!.occursOn;
    items.push({
      day,
      id: reminder.id,
      is: "reminder",
      late: day < today,
      reminder,
    });
  }
  const tasks = input.tasks.toSorted((left, right) =>
    (left.dueAt ?? "").localeCompare(right.dueAt ?? "")
  );
  for (const task of tasks) {
    items.push({
      ...(task.dueAt ? { day: dayOf(task.dueAt, timeZone) } : {}),
      id: task.id,
      is: "task",
      late: task.dueAt !== undefined && Date.parse(task.dueAt) < now.getTime(),
      task,
    });
  }

  const byDay = (left: AheadItem, right: AheadItem) =>
    (left.day ?? "").localeCompare(right.day ?? "");
  const late = items.filter(({ day }) => day && day < today).sort(byDay);
  const ahead = items.filter(({ day }) => day && day >= today);
  const undated = items.filter((item) => !item.day);
  const days = [...new Set(ahead.map(({ day }) => day!))].sort();
  return [
    ...(late.length ? [{ items: late, late: true }] : []),
    ...days.map((day) => ({
      day,
      items: ahead.filter((item) => item.day === day),
      late: false,
    })),
    ...(undated.length ? [{ items: undated, late: false }] : []),
  ];
}
