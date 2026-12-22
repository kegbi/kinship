/**
 * When a task is due: a day, and a time of it only when that matters. A day
 * without a time lasts until its last minute, so a task for today is not
 * late this afternoon.
 */

import {
  addDays,
  dayOf,
  dueAllDay,
  endOfDay,
  instantAt,
  wallClock,
} from "../../lib/when.ts";

export interface Due {
  readonly day: string;
  /** `HH:MM`, or empty for the whole day. */
  readonly time: string;
}

export function dueInstant(
  due: Due | undefined,
  timeZone: string,
): string | undefined {
  if (!due?.day) return undefined;
  return due.time
    ? instantAt(`${due.day}T${due.time}`, timeZone)
    : endOfDay(due.day, timeZone);
}

export function dueOf(
  instant: string | undefined,
  timeZone: string,
): Due | undefined {
  if (!instant) return undefined;
  return {
    day: dayOf(instant, timeZone),
    time: dueAllDay(instant, timeZone)
      ? ""
      : wallClock(instant, timeZone).slice(11),
  };
}

export type DueChoice = "date" | "none" | "today" | "tomorrow";

/** Which of the quick choices says `due`. */
export function dueChoice(due: Due | undefined, today: string): DueChoice {
  if (!due) return "none";
  if (due.time) return "date";
  if (due.day === today) return "today";
  return due.day === addDays(today, 1) ? "tomorrow" : "date";
}
