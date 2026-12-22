/**
 * How a person's history is laid out in time. This month stands under its
 * name with the days of it; everything before that is under its year, so a
 * friend heard from twice a year does not get a heading for each line. A date
 * shows only the parts of it that are known.
 */

import type {
  PersonTimelineItem,
  PersonTimelineKind,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import { dayOf, exactTime, formatDay, weekdayDate } from "../../lib/when.ts";

export type HistoryFilter = "all" | PersonTimelineKind;

/** What the history can be narrowed to, in the words of the menu. */
export const HISTORY_FILTERS: readonly {
  readonly filter: HistoryFilter;
  readonly label: string;
}[] = [
  { filter: "all", label: "Everything" },
  { filter: "note", label: "Notes" },
  { filter: "call", label: "Calls" },
  { filter: "conversation", label: "Messages" },
  { filter: "activity", label: "Meetings" },
  { filter: "life-event", label: "Life events" },
];

export interface HistoryDate {
  /** What it stands under: "December", "Earlier this year", "2021". */
  readonly heading: string;
  /** Its own day: "Sun 20", "25 May", "Sep 2012"; empty when only the year is known. */
  readonly label: string;
  /** The whole of it, for the element's title. */
  readonly title?: string | undefined;
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

export function historyDate(
  item: PersonTimelineItem,
  member: Member,
  today = todayOf(member),
): HistoryDate {
  const { locale } = member;
  let { day, month, year } = item.calendarDate ?? {};
  let title: string | undefined;
  if (!item.calendarDate) {
    const at = item.datePrecision === "full"
      ? dayOf(item.occurredAt, member.effectiveTimezone)
      : item.occurredAt.slice(0, 10);
    [year, month, day] = at.split("-").map(Number);
    if (item.datePrecision === "full") {
      title = exactTime(item.occurredAt, member);
    } else {
      if (!/year/u.test(item.datePrecision)) year = undefined;
      if (!/month/u.test(item.datePrecision)) month = undefined;
      if (!/day/u.test(item.datePrecision)) day = undefined;
    }
  }
  const asDay = `${pad(year ?? 2000, 4)}-${pad(month ?? 1)}-${pad(day ?? 1)}`;
  const heading = year === undefined
    ? "Year unknown"
    : month !== undefined && asDay.slice(0, 7) === today.slice(0, 7)
    ? formatDay(asDay, locale, { month: "long" })
    : pad(year, 4) === today.slice(0, 4)
    ? asDay < today ? "Earlier this year" : "Later this year"
    : String(year);
  const label = month === undefined
    ? ""
    : day === undefined
    ? formatDay(asDay, locale, { month: "short" })
    : asDay === today
    ? "Today"
    : heading === formatDay(asDay, locale, { month: "long" })
    ? weekdayDate(asDay, locale)
    : formatDay(asDay, locale, { day: "numeric", month: "short" });
  return { heading, label, title };
}

export interface HistoryGroup {
  readonly heading: string;
  readonly rows: readonly {
    readonly date: HistoryDate;
    readonly item: PersonTimelineItem;
  }[];
}

/** The history in the order the server gave it, under its headings. */
export function historyGroups(
  items: readonly PersonTimelineItem[],
  member: Member,
  today = todayOf(member),
): readonly HistoryGroup[] {
  const groups: { heading: string; rows: HistoryGroup["rows"][number][] }[] =
    [];
  for (const item of items) {
    const date = historyDate(item, member, today);
    const last = groups.at(-1);
    if (last?.heading === date.heading) last.rows.push({ date, item });
    else groups.push({ heading: date.heading, rows: [{ date, item }] });
  }
  return groups;
}
