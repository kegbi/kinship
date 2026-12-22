/**
 * How a person's dates read, and when each comes round again. A date holds
 * only what is known of it; nothing here fills in a missing year, month, or
 * day.
 */

import type { ImportantDate } from "../../../../../packages/contracts/generated/auth-client.ts";
import { cakeIcon, coffeeIcon, flagIcon, heartIcon } from "../../lib/icons.ts";
import { aheadWords, daysBetween, formatDay } from "../../lib/when.ts";

/** The parts of a date that may be known: an important date, a life event. */
export interface PartialDate {
  readonly day?: number | undefined;
  readonly isYearApproximate?: boolean;
  readonly month?: number | undefined;
  readonly precision: ImportantDate["precision"];
  readonly year?: number | undefined;
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** A calendar day as text; `day` never runs past the end of its month. */
function dayText(year: number, month: number, day: number): string {
  // 29 February falls on the 28th in a common year.
  const last = month === 2 && (year % 4 !== 0 || year % 100 === 0) &&
      year % 400 !== 0
    ? 28
    : 31;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(day, last))}`;
}

/** The date with the parts that are known: "24 December 1988", "about 1988". */
export function dateWords(date: PartialDate, locale: string): string {
  const { day, month, year } = date;
  const inMonth = (options: Intl.DateTimeFormatOptions) =>
    formatDay(dayText(year ?? 2000, month ?? 1, day ?? 1), locale, options);
  const about = year === undefined
    ? ""
    : date.isYearApproximate
    ? `about ${year}`
    : `${year}`;
  if (month === undefined) {
    if (about) return about;
    return day === undefined ? "Date unknown" : `Day ${day} of a month`;
  }
  const known: Intl.DateTimeFormatOptions = {
    ...(day === undefined ? {} : { day: "numeric" }),
    month: "long",
  };
  if (year === undefined) return inMonth(known);
  return date.isYearApproximate
    ? `${inMonth(known)}, ${about}`
    : inMonth({ ...known, year: "numeric" });
}

/** The next time the date comes round, today included. */
export function nextTime(date: PartialDate, today: string): string | undefined {
  const { day, month } = date;
  if (day === undefined || month === undefined) return undefined;
  const year = Number(today.slice(0, 4));
  const first = dayText(year, month, day);
  return first >= today ? first : dayText(year + 1, month, day);
}

/** Whole years between the date and `day`, when its year is known. */
export function yearsBy(date: PartialDate, day: string): number | undefined {
  if (date.year === undefined) return undefined;
  const years = Number(day.slice(0, 4)) - date.year;
  const passed = date.month === undefined ||
    dayText(Number(day.slice(0, 4)), date.month, date.day ?? 1) <= day;
  return years - (passed ? 0 : 1) > 0 ? years - (passed ? 0 : 1) : undefined;
}

export const DATE_ICONS: Readonly<Record<ImportantDate["kind"], string>> = {
  birthday: cakeIcon,
  custom: flagIcon,
  deceased: heartIcon,
  first_met: coffeeIcon,
};

/** What the date is. */
export function dateName(
  date: Pick<ImportantDate, "kind" | "label">,
): string {
  if (date.kind === "birthday") return "Birthday";
  if (date.kind === "deceased") return "Died";
  if (date.kind === "first_met") return "First met";
  return date.label ?? "Date";
}

/** The word beside a date: what it is, or how old somebody is or turns. */
export function dateNote(
  date: ImportantDate,
  today: string,
  locale: string,
  options: { readonly deceased?: boolean } = {},
): string {
  if (date.kind !== "birthday" || options.deceased) return dateName(date);
  const next = nextTime(date, today);
  const turning = next ? yearsBy(date, next) : undefined;
  const about = date.isYearApproximate ? "about " : "";
  if (next && daysBetween(today, next) < 7) {
    const when = aheadWords(next, today, locale);
    const on = when === "today" || when === "tomorrow" ? when : `on ${when}`;
    return `${turning ? `${about}${turning}` : "Birthday"} ${on}`;
  }
  const age = yearsBy(date, today);
  return age ? `${about}${age} years old` : "Birthday";
}

/** What an anniversary says on its day: "Turns 38", "Married Jane". */
export function anniversary(
  date: ImportantDate,
  day: string,
): { readonly note?: string; readonly title: string } {
  const years = date.isYearApproximate ? undefined : yearsBy(date, day);
  if (date.kind === "birthday") {
    return years
      ? { note: "Birthday", title: `Turns ${years}` }
      : { title: "Birthday" };
  }
  const title = date.kind === "deceased" ? "The day they died" : dateName(date);
  return years
    ? { note: `${years} ${years === 1 ? "year" : "years"}`, title }
    : { title };
}

const ORDER: readonly ImportantDate["kind"][] = [
  "birthday",
  "first_met",
  "custom",
  "deceased",
];

/** Birthday first, then the day you met, then the rest from the oldest. */
export function sortDates(
  dates: readonly ImportantDate[],
): readonly ImportantDate[] {
  const key = (date: ImportantDate) =>
    `${ORDER.indexOf(date.kind)}-${pad(date.year ?? 9999, 4)}-${
      pad(date.month ?? 99)
    }-${pad(date.day ?? 99)}-${date.id}`;
  return [...dates].sort((left, right) => key(left) < key(right) ? -1 : 1);
}
