/**
 * Which events the history asks for, and how an answer is split into days.
 * What an event says is in `sentences.ts`.
 */

import type {
  AuditEvent,
  AuditHistoryInput,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import type { TimePreferences } from "../../lib/time-presentation.ts";
import {
  addDays,
  dayOf,
  daysBetween,
  formatDay,
  instantAt,
  shortDate,
} from "../../lib/when.ts";

export type Span = "any" | "between" | "month" | "today" | "week" | "year";

export const SPANS: readonly { readonly label: string; readonly span: Span }[] =
  [
    { label: "Any time", span: "any" },
    { label: "Today", span: "today" },
    { label: "Last 7 days", span: "week" },
    { label: "Last 30 days", span: "month" },
    { label: "This year", span: "year" },
    { label: "Between two days", span: "between" },
  ];

interface Chosen {
  readonly id: string;
  readonly name: string;
}

export interface Filters {
  /** One kind of event; empty for every kind. */
  readonly action: string;
  /** Who did it. */
  readonly by?: Chosen | undefined;
  /** The first day, when the time is between two days. */
  readonly from: string;
  /** Who it is about. */
  readonly person?: Chosen | undefined;
  readonly span: Span;
  /** The last day, when the time is between two days. */
  readonly to: string;
}

export const NO_FILTERS: Filters = {
  action: "",
  from: "",
  span: "any",
  to: "",
};

/** What a list of events is of; another one is another list. */
export function filterKey(filters: Filters): string {
  const { action, by, from, person, span, to } = filters;
  return [action, by?.id, person?.id, span, from, to].join(" ");
}

function firstDay({ from, span }: Filters, today: string): string {
  switch (span) {
    case "any":
      return "";
    case "between":
      return from;
    case "month":
      return addDays(today, -29);
    case "today":
      return today;
    case "week":
      return addDays(today, -6);
    case "year":
      return `${today.slice(0, 4)}-01-01`;
  }
}

/** The search the filters ask for, from midnight to midnight of the member. */
export function historyInput(
  filters: Filters,
  member: TimePreferences,
  today: string,
): AuditHistoryInput {
  const midnight = (day: string) =>
    instantAt(`${day}T00:00`, member.effectiveTimezone);
  const first = firstDay(filters, today);
  const last = filters.span === "between" ? filters.to : "";
  const from = first ? midnight(first) : undefined;
  const to = last ? midnight(addDays(last, 1)) : undefined;
  return {
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.by ? { actorMemberId: filters.by.id } : {}),
    ...(from ? { from } : {}),
    limit: 20,
    ...(filters.person ? { personId: filters.person.id } : {}),
    ...(to ? { to } : {}),
  };
}

export interface HistoryDay {
  readonly events: readonly AuditEvent[];
  /** "Today", "Yesterday", "9 Jan". */
  readonly head: string;
  /** The weekday, or the date of a day that is called by a word. */
  readonly note: string;
}

export function historyDays(
  events: readonly AuditEvent[],
  member: TimePreferences,
  today: string,
): readonly HistoryDay[] {
  const days = new Map<string, AuditEvent[]>();
  for (const event of events) {
    const day = dayOf(event.occurredAt, member.effectiveTimezone);
    const others = days.get(day);
    if (others) others.push(event);
    else days.set(day, [event]);
  }
  return [...days].map(([day, onDay]) => {
    const date = shortDate(day, today, member.locale);
    const ago = daysBetween(day, today);
    return ago === 0 || ago === 1
      ? { events: onDay, head: ago ? "Yesterday" : "Today", note: date }
      : {
        events: onDay,
        head: date,
        note: formatDay(day, member.locale, { weekday: "long" }),
      };
  });
}
