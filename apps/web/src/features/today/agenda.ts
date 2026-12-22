/**
 * What the day holds, in the order it matters: what is late, then day by day,
 * and in one line whatever the rest of the month brings. The people whose turn
 * it is to hear from the member are a list of their own.
 */

import type {
  TodayAttention,
  TodayAttentionItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  bellIcon,
  cakeIcon,
  flagIcon,
  heartIcon,
  starIcon,
} from "../../lib/icons.ts";
import type { Member } from "../../lib/member.ts";
import { DELETED_PERSON } from "../../lib/person-name.ts";
import {
  clockTime,
  dayOf,
  daysBetween,
  dueAllDay,
  lateSince,
  shortDate,
} from "../../lib/when.ts";
import { peopleWords } from "../../lib/contacts.ts";

type Kind<Name extends TodayAttentionItem["kind"]> = Extract<
  TodayAttentionItem,
  { readonly kind: Name }
>;

export type AgendaItem = Exclude<TodayAttentionItem, Kind<"cadence">>;
export type ReachOut = Kind<"cadence">;

export interface AgendaRow {
  readonly day: string;
  readonly href?: string | undefined;
  /** Absent for a task: its box stands in its place. */
  readonly icon?: string;
  readonly item: AgendaItem;
  /** Whose it is, unless the title says so already. */
  readonly person?:
    | { readonly href: string; readonly name: string }
    | undefined;
  readonly title: string;
  /** A reminder whose message did not arrive; only the member can end it. */
  readonly undelivered: boolean;
  readonly when?:
    | { readonly late: boolean; readonly words: string }
    | undefined;
}

export interface Agenda {
  readonly days: readonly {
    readonly day: string;
    readonly rows: readonly AgendaRow[];
  }[];
  readonly late: readonly AgendaRow[];
  /** More is late than the answer had room for. */
  readonly lateCut: boolean;
  /** After the next seven days, until thirty. */
  readonly later: readonly AgendaRow[];
  /** Whose turn comes after the next seven days. */
  readonly next: readonly ReachOut[];
  /** Whose turn has come, or comes within them. */
  readonly reachOut: readonly ReachOut[];
  /** Somebody's turn has come, today or before. */
  readonly waiting: boolean;
}

const isAgenda = (item: TodayAttentionItem): item is AgendaItem =>
  item.kind !== "cadence";
const isReachOut = (item: TodayAttentionItem): item is ReachOut =>
  item.kind === "cadence";

/** The most items the API answers in one group. */
const GROUP_LIMIT = 20;

export function agendaOf(
  answer: TodayAttention,
  member: Member,
  now = new Date(),
): Agenda {
  const { attention, date: today, upcoming } = answer;
  const row = (item: AgendaItem) => rowOf(item, today, member, now);
  const near = [...attention.today, ...attention.nextSevenDays]
    .filter(isAgenda).map(row);
  const days = [...new Set(near.map(({ day }) => day))].sort();
  return {
    days: days.map((day) => ({
      day,
      rows: near.filter((entry) => entry.day === day),
    })),
    late: attention.overdue.filter(isAgenda).map(row),
    lateCut: attention.overdue.length >= GROUP_LIMIT,
    later: upcoming.filter(isAgenda).map(row),
    next: upcoming.filter(isReachOut),
    reachOut: [
      ...attention.overdue,
      ...attention.today,
      ...attention.nextSevenDays,
    ].filter(isReachOut),
    waiting: [...attention.overdue, ...attention.today].some(isReachOut),
  };
}

/** The part of a person's page that owns it, or the page of all tasks. */
function destination(item: AgendaItem): string | undefined {
  if (!item.person || item.person.unavailable) {
    return item.kind === "task" ? "/app/tasks" : undefined;
  }
  const section = {
    "important-date": "important-dates",
    "life-event": "life-events",
    reminder: "reminders",
    task: "tasks",
  }[item.kind];
  return `/app/people/${item.person.id}?section=${section}`;
}

const DATE_ICONS: Readonly<Record<string, string>> = {
  birthday: cakeIcon,
  first_met: heartIcon,
};

const yearsWords = (years: number) =>
  `${years} ${years === 1 ? "year" : "years"}`;

/** What a date is that day; `inTitle` when the words name the person. */
function dateHappening(
  item: Kind<"important-date">,
): {
  readonly inTitle: boolean;
  readonly note?: string;
  readonly title: string;
} {
  const { dateKind, person, title, years } = item;
  const name = person?.name;
  if (name && dateKind === "birthday") {
    return years
      ? { inTitle: true, note: "Birthday", title: `${name} turns ${years}` }
      : { inTitle: true, title: `${name}’s birthday` };
  }
  if (name && dateKind === "first_met") {
    return {
      inTitle: true,
      title: years
        ? `${yearsWords(years)} since you met ${name}`
        : `The day you met ${name}`,
    };
  }
  if (name && dateKind === "deceased") {
    return {
      inTitle: true,
      title: years
        ? `${yearsWords(years)} since ${name} died`
        : `The day ${name} died`,
    };
  }
  return {
    inTitle: false,
    ...(years ? { note: yearsWords(years) } : {}),
    title,
  };
}

function rowOf(
  item: AgendaItem,
  today: string,
  member: Member,
  now: Date,
): AgendaRow {
  const zone = member.effectiveTimezone;
  const day = "occursOn" in item ? item.occursOn : dayOf(item.dueAt, zone);
  const person = item.person && {
    href: `/app/people/${item.person.id}`,
    name: item.person.unavailable ? DELETED_PERSON : item.person.name,
  };
  const row = { day, href: destination(item), item, undelivered: false };
  if (item.kind === "important-date") {
    const { inTitle, note, title } = dateHappening(item);
    return {
      ...row,
      icon: DATE_ICONS[item.dateKind] ?? flagIcon,
      ...(inTitle ? {} : { person }),
      title,
      ...(note ? { when: { late: false, words: note } } : {}),
    };
  }
  if (item.kind === "life-event") {
    return { ...row, icon: starIcon, person, title: item.title };
  }
  const late = daysBetween(day, today);
  if (item.kind === "reminder") {
    const undelivered = item.reminderStatus === "failed" ||
      item.reminderStatus === "manual_attention";
    return {
      ...row,
      icon: bellIcon,
      person,
      title: item.title,
      undelivered: undelivered && !item.person?.unavailable,
      when: undelivered
        ? {
          late: true,
          words: item.channel === "email"
            ? "The email didn’t go out"
            : "It didn’t reach you",
        }
        : late > 0
        ? { late: true, words: lateSince(day, today) }
        : { late: false, words: clockTime(item.dueAt, member) },
    };
  }
  const when = late > 0
    ? { late: true, words: lateSince(day, today) }
    : dueAllDay(item.dueAt, zone)
    ? undefined
    : {
      late: Date.parse(item.dueAt) < now.getTime(),
      words: `by ${clockTime(item.dueAt, member)}`,
    };
  return { ...row, person, title: item.title, when };
}

/** One of the rest of the month: "Renew passport by 2 Jan". */
export function laterWords(
  { day, item, title }: AgendaRow,
  today: string,
  member: Member,
): string {
  // A date stays on one line.
  const date = shortDate(day, today, member.locale).replaceAll(" ", "\u00a0");
  return `${title} ${item.kind === "task" ? "by" : "on"} ${date}`;
}

const NUMBERS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
];
const count = (value: number) => NUMBERS[value] ?? String(value);

/**
 * The day in a sentence or two: "Two things are late, one is due today. Grace
 * Hollow has a birthday tomorrow." `done` are the ticked ones.
 */
export function daySentence(
  agenda: Agenda,
  today: string,
  done: ReadonlySet<string> = new Set(),
): string {
  const open = (rows: readonly AgendaRow[]) =>
    rows.filter(({ item }) =>
      (item.kind === "task" || item.kind === "reminder") && !done.has(item.id)
    ).length;
  const ofDay = (days: number) =>
    agenda.days.find(({ day }) => daysBetween(today, day) === days)?.rows ?? [];
  const late = open(agenda.late);
  const due = open(ofDay(0));
  const things = (value: number) =>
    `${count(value)} ${value === 1 ? "thing is" : "things are"}`;
  const lateThings = agenda.lateCut
    ? `At least ${things(late).toLowerCase()}`
    : things(late);
  const work = late > 0
    ? due > 0
      ? `${lateThings} late, ${count(due).toLowerCase()} ${
        due === 1 ? "is" : "are"
      } due today.`
      : `${lateThings} late.`
    : due > 0
    ? `${things(due)} due today.`
    : agenda.waiting
    ? "Nothing is due today."
    : "Nothing is due today, and nobody is waiting to hear from you.";
  const birthdays = (days: number) =>
    ofDay(days).flatMap(({ item }) =>
      item.kind === "important-date" && item.dateKind === "birthday" &&
        item.person
        ? [item.person.name]
        : []
    );
  for (const [days, word] of [[0, "today"], [1, "tomorrow"]] as const) {
    const names = birthdays(days);
    if (names.length === 0) continue;
    const have = names.length === 1 ? "has a birthday" : "have birthdays";
    return `${work} ${peopleWords(names)} ${have} ${word}.`;
  }
  return work;
}
