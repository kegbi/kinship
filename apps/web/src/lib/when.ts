/**
 * Dates in words. People read "yesterday", "Thursday", and "2 days late"
 * faster than a timestamp, so every screen says a near date this way and
 * keeps the exact time in the element's title.
 *
 * A day is a `YYYY-MM-DD` string in the member's own time zone (`dayOf`), so
 * the arithmetic never depends on the machine's zone or on a clock change.
 * The words are lower case, ready for the middle of a sentence; `sentence`
 * capitalises one that stands alone.
 */

import type { TimePreferences } from "./time-presentation.ts";

const DAY_MS = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

/** A kept formatter: making one costs far more than using it. */
function format(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(options)}`;
  let found = formats.get(key);
  if (!found) {
    try {
      found = new Intl.DateTimeFormat(locale, options);
    } catch {
      // An unknown locale or zone must not take the page down with it.
      found = new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" });
    }
    formats.set(key, found);
  }
  return found;
}

/** The calendar day `instant` falls on in `timeZone`. */
export function dayOf(instant: Date | string, timeZone: string): string {
  const parts = format("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).formatToParts(new Date(instant));
  const part = (type: string) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
}

const utc = (day: string): number => Date.parse(`${day.slice(0, 10)}T00:00Z`);

/** How many days `to` is after `from`; negative when it is before. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** The day `count` days after `day`. */
export function addDays(day: string, count: number): string {
  return new Date(utc(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** A calendar day, formatted without letting a time zone move it. */
export function formatDay(
  day: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return format(locale, { ...options, calendar: "gregory", timeZone: "UTC" })
    .format(new Date(utc(day)));
}

/** "9 Jan", and "9 Jan 2024" once the year is no longer obvious. */
export function shortDate(day: string, today: string, locale: string): string {
  const near = Math.abs(daysBetween(today, day)) < 300;
  return formatDay(day, locale, {
    day: "numeric",
    month: "short",
    ...(near ? {} : { year: "numeric" }),
  });
}

/** "Monday, 21 December". */
export function longDay(day: string, locale: string): string {
  return formatDay(day, locale, {
    day: "numeric",
    month: "long",
    weekday: "long",
  });
}

/** "Wed 23": a day whose month is said above it, or is plain. */
export function weekdayDate(day: string, locale: string): string {
  return `${formatDay(day, locale, { weekday: "short" })} ${
    formatDay(day, locale, { day: "numeric" })
  }`;
}

/** A day at the head of what is on it: "Today", "Tomorrow", "Wed 23", "9 Jan". */
export function dayHead(day: string, today: string, locale: string): string {
  const days = daysBetween(today, day);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days > 1 && days < 8
    ? weekdayDate(day, locale)
    : shortDate(day, today, locale);
}

/** The same for what is behind: "Today", "Yesterday", "Sat 19", "9 Dec". */
export function pastHead(day: string, today: string, locale: string): string {
  const days = daysBetween(day, today);
  if (days === 1) return "Yesterday";
  return days > 1 && days < 7
    ? weekdayDate(day, locale)
    : dayHead(day, today, locale);
}

/** "3 days", "10 weeks", "5 months", "2 years". */
function span(days: number): string {
  const [count, unit] = days < 14
    ? [days, "day"]
    : days < 84
    ? [Math.floor(days / 7), "week"]
    : days < 730
    ? [Math.max(3, Math.floor(days / 30.44)), "month"]
    : [Math.floor(days / 365.25), "year"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** When something was: "today", "yesterday", "9 days ago". */
export function agoWords(day: string, today: string): string {
  const days = daysBetween(day, today);
  if (days <= 0) return "today";
  return days === 1 ? "yesterday" : `${span(days)} ago`;
}

/** When something will be: "today", "tomorrow", "Thursday", "9 Jan". */
export function aheadWords(day: string, today: string, locale: string): string {
  const days = daysBetween(today, day);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return days > 1 && days < 7
    ? formatDay(day, locale, { weekday: "long" })
    : shortDate(day, today, locale);
}

/** How long ago something was due: "2 days late". */
export function lateWords(day: string, today: string): string {
  return `${span(Math.max(1, daysBetween(day, today)))} late`;
}

/** When something still to do was due: "Yesterday", "2 days late". */
export function lateSince(day: string, today: string): string {
  return daysBetween(day, today) === 1 ? "Yesterday" : lateWords(day, today);
}

/** "every week", "every 2 months". */
export function everyWords(
  count: number,
  unit: "day" | "month" | "week" | "year",
): string {
  return count === 1 ? `every ${unit}` : `every ${count} ${unit}s`;
}

/** How far `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function zoneOffset(instant: number, timeZone: string): number {
  const parts = format("en-US", {
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
    minute: "numeric",
    month: "numeric",
    second: "numeric",
    timeZone,
    year: "numeric",
  }).formatToParts(instant);
  const part = (type: string) =>
    Number(parts.find((candidate) => candidate.type === type)?.value);
  return Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  ) - Math.floor(instant / 1000) * 1000;
}

/** What a clock in `timeZone` shows at `instant`: "2026-12-21T17:05". */
export function wallClock(instant: Date | string, timeZone: string): string {
  const time = new Date(instant).getTime();
  return new Date(time + zoneOffset(time, timeZone)).toISOString().slice(0, 16);
}

/** The instant a clock in `timeZone` shows `wall`, when `wall` is a time. */
export function instantAt(wall: string, timeZone: string): string | undefined {
  const asUtc = Date.parse(`${wall}Z`);
  if (!Number.isFinite(asUtc)) return undefined;
  // The offset is asked for twice: the first answer may be from the other
  // side of a clock change.
  const near = asUtc - zoneOffset(asUtc, timeZone);
  return new Date(asUtc - zoneOffset(near, timeZone)).toISOString();
}

/** The last minute of `day`: when something due on a day, not at a time, is due. */
export function endOfDay(day: string, timeZone: string): string | undefined {
  return instantAt(`${day}T23:59`, timeZone);
}

/** Whether something is due on a day rather than at a time of it. */
export function dueAllDay(instant: string, timeZone: string): boolean {
  return wallClock(instant, timeZone).endsWith("T23:59");
}

/** The time of day, as the member's locale writes it: "17:00". */
export function clockTime(
  instant: string,
  preferences: TimePreferences,
): string {
  return format(preferences.locale, {
    timeStyle: "short",
    timeZone: preferences.effectiveTimezone,
  }).format(new Date(instant));
}

/** The exact time, for an element's title. */
export function exactTime(
  instant: string,
  preferences: TimePreferences,
): string {
  return format(preferences.locale, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: preferences.effectiveTimezone,
  }).format(new Date(instant));
}

/** Words that stand on their own, not in a sentence. */
export function sentence(words: string): string {
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}
