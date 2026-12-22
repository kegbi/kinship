/**
 * What `?section=` can name on the person page, and where that is.
 *
 * `/app/people/:personId` is one page for everything about a person. The page
 * catalog gives it 22 stable section ids, in this order, and links from the
 * search, Today, and outside use them. The page itself is made of fewer
 * blocks, so several ids lead to the same one: all that happened is one
 * history, narrowed to what was asked for.
 *
 * This is pure data, so Deno tools can read it too.
 */

import type { HistoryFilter } from "./history.ts";

/** The blocks of the page. */
export type PersonBlock =
  | "ahead"
  | "contact"
  | "dates"
  | "family"
  | "files"
  | "head"
  | "history"
  | "know"
  | "met"
  | "money"
  | "pets"
  | "work";

/** The workspace profile modules (`workspace_profile_modules.key`). */
export type SectionVisibilityKey =
  | "activities"
  | "addresses"
  | "calls"
  | "contact-methods"
  | "conversations"
  | "first-meeting"
  | "food-preferences"
  | "life-events"
  | "notes"
  | "pets"
  | "relationships"
  | "tasks"
  | "work";

export interface PersonSectionEntry<Id extends string = string> {
  /** The block it leads to; the history of changes has a page of its own. */
  readonly block: PersonBlock | "audit";
  /** What the history is narrowed to. */
  readonly filter?: HistoryFilter;
  readonly id: Id;
  readonly title: string;
  /** The module that turns it off; without one it is always there. */
  readonly visibilityKey: SectionVisibilityKey | null;
}

const section = <const Id extends string>(
  id: Id,
  title: string,
  block: PersonSectionEntry["block"],
  visibilityKey: SectionVisibilityKey | null = null,
  filter?: HistoryFilter,
): PersonSectionEntry<Id> => ({
  block,
  ...(filter ? { filter } : {}),
  id,
  title,
  visibilityKey,
});

/** Every section, in page-catalog order. */
export const PERSON_SECTIONS = [
  section("identity-summary", "Identity summary", "head"),
  section("important-dates", "Important dates", "dates"),
  section("contact-methods", "Contact methods", "contact", "contact-methods"),
  section("addresses", "Addresses", "contact", "addresses"),
  section("relationships", "Relationships", "family", "relationships"),
  section("first-meeting", "First meeting", "met", "first-meeting"),
  section("work", "Work", "work", "work"),
  section("food-preferences", "Food preferences", "know", "food-preferences"),
  section("pets", "Pets", "pets", "pets"),
  section(
    "life-events",
    "Life events",
    "history",
    "life-events",
    "life-event",
  ),
  section("notes", "Notes", "history", "notes", "note"),
  section(
    "conversations",
    "Conversations",
    "history",
    "conversations",
    "conversation",
  ),
  section("calls", "Calls", "history", "calls", "call"),
  section("activities", "Activities", "history", "activities", "activity"),
  section("tasks", "Tasks", "ahead", "tasks"),
  section("reminders", "Reminders", "ahead"),
  section("stay-in-touch", "Stay in touch", "head"),
  section("gifts", "Gifts", "money"),
  section("debts", "Debts", "money"),
  section("documents", "Documents", "files"),
  section("photos", "Photos", "files"),
  section("audit-summary", "Audit summary", "audit"),
] as const;

export type PersonSectionId = typeof PERSON_SECTIONS[number]["id"];

/** The entry for `id`, when `id` names a section. */
export function personSection(
  id: string | null | undefined,
): PersonSectionEntry<PersonSectionId> | undefined {
  return PERSON_SECTIONS.find((entry) => entry.id === id);
}
