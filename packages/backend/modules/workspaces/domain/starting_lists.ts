/**
 * What a workspace's own lists hold before anybody edits them.
 *
 * Without a contact type there is no phone number to save, so every workspace
 * is given these when it is provisioned. From then on they are its ordinary
 * entries: it may rename, reorder, turn off, or delete each of them.
 *
 * A workspace that keeps no entry at all in a list, not even an archived one,
 * is given that list's entries when the list is next read for use. This is
 * also why the last entry of a list cannot be deleted: a list somebody emptied
 * would fill again.
 *
 * Reminder rules are a sixth such list. `planning` owns them, and keeps their
 * entries and the same two rules itself.
 */

import type {
  ContactMethodKind,
  PersonalizationSection,
} from "./personalization_rules.ts";

export type StartingList = Extract<
  PersonalizationSection,
  | "activity-types"
  | "contact-labels"
  | "contact-method-types"
  | "gender-options"
  | "life-event-types"
>;

export interface StartingEntry {
  readonly kind?: ContactMethodKind;
  readonly name: string;
  /** The URI scheme a contact method of this type opens with. */
  readonly protocol?: string;
}

const named = (...names: readonly string[]): readonly StartingEntry[] =>
  names.map((name) => ({ name }));

/** Each list's entries, in the order the list shows them. */
export const STARTING_LISTS: Readonly<
  Record<StartingList, readonly StartingEntry[]>
> = {
  "activity-types": named(
    "Meal",
    "Coffee or drinks",
    "Walk",
    "Sport",
    "Visit",
    "Trip",
    "Party",
    "Film, show or concert",
  ),
  "contact-labels": named("Home", "Work", "Other"),
  "contact-method-types": [
    { kind: "phone", name: "Mobile", protocol: "tel" },
    { kind: "email", name: "Email", protocol: "mailto" },
    { kind: "phone", name: "Home phone", protocol: "tel" },
    { kind: "phone", name: "Work phone", protocol: "tel" },
    { kind: "url", name: "Website", protocol: "https" },
    { kind: "im", name: "WhatsApp" },
    { kind: "im", name: "Signal" },
    { kind: "im", name: "Telegram" },
    { kind: "social", name: "Instagram" },
    { kind: "social", name: "LinkedIn" },
  ],
  "gender-options": named("Woman", "Man", "Non-binary"),
  "life-event-types": named(
    "New job",
    "Moved home",
    "Graduated",
    "Engaged",
    "Married",
    "Became a parent",
    "Separated",
    "Retired",
    "Lost someone close",
    "Big trip",
  ),
};

/** Whether a section is one of the lists above. */
export function isStartingList(
  section: PersonalizationSection,
): section is StartingList {
  return Object.hasOwn(STARTING_LISTS, section);
}
