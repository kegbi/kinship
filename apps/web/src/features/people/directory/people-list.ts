/**
 * What the People page's address, filters, and rows say. Nothing here touches
 * the document or the network.
 */

import type {
  PeopleBulkItemResult,
  PeopleDirectoryInput,
  PeopleDirectoryLifecycle,
  PeopleDirectoryPerson,
  PeopleDirectorySort,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { AvatarRing } from "../../../components/ui/avatar.tsx";
import type { Member } from "../../../lib/member.ts";
import { displayPersonName } from "../../../lib/person-name.ts";
import { rhythmWords, ringOf } from "../../../lib/rhythm.ts";
import {
  agoWords,
  aheadWords,
  dayOf,
  daysBetween,
  dueAllDay,
  exactTime,
} from "../../../lib/when.ts";

/** Somebody was archived, brought back, tagged, or deleted from the list. */
export const PEOPLE_CHANGED_EVENT = "kinship:people-changed";

/** The largest page the API serves. */
export const PAGE_SIZE = 50;

/** How many people one change may take, as the API caps it. */
export const SELECTION_LIMIT = 100;

/** The orders the list offers, by the words after "Sort by". */
export const SORTS: Readonly<Record<PeopleDirectorySort, string>> = {
  "family-name": "last name",
  "given-name": "first name",
  "last-contacted": "last contact",
  "recently-added": "recently added",
  "recently-updated": "recently changed",
};

export const SORT_ORDER: readonly PeopleDirectorySort[] = [
  "given-name",
  "family-name",
  "last-contacted",
  "recently-added",
  "recently-updated",
];

/** What the list shows, as its address says it. */
export interface ListQuery {
  /** Only those whose turn it is to hear from the member. */
  readonly reachOut: boolean;
  readonly search: string;
  readonly sort: PeopleDirectorySort;
  readonly starred: boolean;
  readonly starredFirst: boolean;
  /** A tag's id, or "" for any. */
  readonly tagId: string;
}

const FLAGS = ["starred", "reachOut", "starredFirst"] as const;
const isId = (text: string) =>
  /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/iu
    .test(text);

/** What an address asks for; `usual` is the order the member's lists have. */
export function queryOf(
  address: string,
  usual: PeopleDirectorySort,
): ListQuery {
  const named = new URLSearchParams(address);
  const flag = (name: string) => named.get(name) === "1";
  const sort = named.get("sort") ?? "";
  const tagId = named.get("tag") ?? "";
  return {
    reachOut: flag("reachOut"),
    search: (named.get("search") ?? "").trim(),
    sort: SORT_ORDER.find((known) => known === sort) ?? usual,
    starred: flag("starred"),
    starredFirst: flag("starredFirst"),
    tagId: isId(tagId) ? tagId : "",
  };
}

export function addressOf(
  path: string,
  query: ListQuery,
  usual: PeopleDirectorySort,
): string {
  const named = new URLSearchParams();
  if (query.search) named.set("search", query.search);
  if (query.tagId) named.set("tag", query.tagId);
  for (const flag of FLAGS) if (query[flag]) named.set(flag, "1");
  if (query.sort !== usual) named.set("sort", query.sort);
  return named.size > 0 ? `${path}?${named}` : path;
}

export function inputOf(
  lifecycle: PeopleDirectoryLifecycle,
  { reachOut, search, sort, starred, starredFirst, tagId }: ListQuery,
): PeopleDirectoryInput {
  return {
    lifecycle,
    limit: PAGE_SIZE,
    sort,
    ...(reachOut ? { reachOut } : {}),
    ...(search ? { search } : {}),
    ...(starred ? { starred } : {}),
    ...(starredFirst ? { starredFirst } : {}),
    ...(tagId ? { tagId } : {}),
  };
}

/** Whether the list leaves anybody out. */
export function isNarrowed(query: ListQuery): boolean {
  return Boolean(
    query.reachOut || query.search || query.starred || query.tagId,
  );
}

/* ---- One person's row ---- */

export interface PersonNames {
  readonly name: string;
  /** What else they go by, said after it. */
  readonly nickname?: string;
}

export function namesOf(
  person: PeopleDirectoryPerson,
  order: Member["nameOrder"],
): PersonNames {
  const { familyName, givenName, middleName, nickname } = person;
  const formal = [givenName, middleName, familyName].some((part) =>
    part?.trim()
  );
  return formal && nickname?.trim()
    ? {
      name: displayPersonName({ ...person, nickname: "" }, order),
      nickname: nickname.trim(),
    }
    : { name: displayPersonName(person, order) };
}

/** The names the server sorts by, the first that is there. */
const SORTED_BY = {
  "family-name": ["familyName", "nickname", "givenName"],
  "given-name": ["givenName", "nickname", "familyName"],
} as const;

/**
 * The letter a person stands under: that of the name the list is sorted by,
 * without its accent. Nothing in a list that is not sorted by name.
 */
export function letterOf(
  person: PeopleDirectoryPerson,
  sort: PeopleDirectorySort,
): string {
  if (sort !== "family-name" && sort !== "given-name") return "";
  const word = SORTED_BY[sort].map((key) => person[key]?.trim())
    .find(Boolean) ?? "";
  return /\p{L}/u.exec(word.normalize("NFD"))?.[0].toLocaleUpperCase() ?? "#";
}

/** Who they are: the sentence somebody wrote, or else what they do. */
export function whoOf(person: PeopleDirectoryPerson): string {
  const { description, occupation } = person;
  if (description) return description;
  if (!occupation) return "";
  const { organizationName, title } = occupation;
  return organizationName ? `${title} at ${organizationName}` : title;
}

export interface LastContact {
  /** Everything about it, for the row's tooltip. */
  readonly detail: string;
  /** The time until the next one has passed; `lateBy` says by how much. */
  readonly lateBy?: string;
  readonly ring?: AvatarRing | undefined;
  /** "3 days ago", or nothing when there was none. */
  readonly words?: string;
}

export function lastContactOf(
  { cadence, lastContactAt }: PeopleDirectoryPerson,
  today: string,
  member: Member,
): LastContact {
  const rhythm = cadence && rhythmWords(cadence, today, member);
  return {
    detail: [
      ...(lastContactAt
        ? [`Last contact ${exactTime(lastContactAt, member)}`]
        : []),
      ...(rhythm ? [rhythm.every, rhythm.next] : []),
    ].join(" · "),
    ...(rhythm?.late ? { lateBy: rhythm.next } : {}),
    ring: ringOf(cadence, today, member),
    ...(lastContactAt
      ? {
        words: agoWords(
          dayOf(lastContactAt, member.effectiveTimezone),
          today,
        ),
      }
      : {}),
  };
}

export interface ComingUp {
  readonly is: "far" | "late" | "near";
  readonly title: string;
  /** "tomorrow", "Sunday", "2 Feb", "late". */
  readonly when: string;
}

const DATES: Readonly<Record<string, string>> = {
  birthday: "Birthday",
  deceased: "The day they died",
  first_met: "The day you met",
};

export function comingUpOf(
  { comingUp }: PeopleDirectoryPerson,
  today: string,
  member: Member,
  now = new Date(),
): ComingUp | undefined {
  if (!comingUp) return undefined;
  const zone = member.effectiveTimezone;
  const { title } = comingUp;
  const day = comingUp.kind === "task"
    ? dayOf(comingUp.dueAt, zone)
    : comingUp.occursOn;
  const left = daysBetween(today, day);
  const passed = comingUp.kind === "task" && left === 0 &&
    !dueAllDay(comingUp.dueAt, zone) &&
    Date.parse(comingUp.dueAt) < now.getTime();
  if (left < 0 || passed) return { is: "late", title, when: "late" };
  return {
    is: left < 8 ? "near" : "far",
    title: comingUp.kind === "important-date"
      ? DATES[comingUp.dateKind] ?? title
      : title,
    when: aheadWords(day, today, member.locale),
  };
}

/* ---- Several people at once ---- */

/** Whoever is chosen, by id, with the name to call them by. */
export type Selection = ReadonlyMap<string, string>;

export interface Chosen {
  /** There was no room for everybody. */
  readonly full: boolean;
  readonly selection: Selection;
}

/** `selection` with `people` in it, as far as there is room. */
export function choose(
  selection: Selection,
  people: readonly PeopleDirectoryPerson[],
  order: Member["nameOrder"],
): Chosen {
  const next = new Map(selection);
  const fresh = people.filter(({ id }) => !next.has(id));
  for (const person of fresh.slice(0, SELECTION_LIMIT - next.size)) {
    next.set(person.id, namesOf(person, order).name);
  }
  return { full: next.size < selection.size + fresh.length, selection: next };
}

export function leave(
  selection: Selection,
  people: readonly Pick<PeopleDirectoryPerson, "id">[],
): Selection {
  const next = new Map(selection);
  for (const { id } of people) next.delete(id);
  return next;
}

export const countWords = (count: number) =>
  `${count} ${count === 1 ? "person" : "people"}`;

const REASONS: Readonly<Record<string, string>> = {
  archived_write_rejected: "archived, so nothing about them can change",
  forbidden: "you can’t change things here any more",
  not_found: "not in this workspace any more",
  section_hidden: "tags are turned off here",
  stale: "changed by someone else just now",
  tag_unavailable: "that tag isn’t there any more",
};

export interface NotChanged {
  readonly id: string;
  readonly name: string;
  readonly reason: string;
}

/** Who a change did not reach, and why. */
export function notChanged(
  results: readonly PeopleBulkItemResult[],
  selection: Selection,
): readonly NotChanged[] {
  return results.filter(({ outcome }) =>
    outcome === "failed" || outcome === "skipped"
  ).map(({ code, outcome, personId }) => ({
    id: personId,
    name: selection.get(personId) ?? "Someone",
    reason: REASONS[outcome === "skipped" ? "forbidden" : code ?? ""] ??
      "it didn’t work this time",
  }));
}
