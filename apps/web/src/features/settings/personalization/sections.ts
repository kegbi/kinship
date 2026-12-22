/**
 * The lists a workspace keeps, in the order the page offers them. The page,
 * its island, and the search of the settings overview all read this, so it
 * carries nothing else. The IDs are part of the address (`?section=tags`).
 */

import type { PersonalizationSection } from "../../../../../../packages/contracts/generated/auth-client.ts";

export interface ListSection {
  /** What the last line offers, where a list can grow. */
  readonly add?: string;
  readonly id: PersonalizationSection;
  readonly label: string;
  /** What the list is for, in one line under the chips. */
  readonly text: string;
}

const SECTIONS: readonly [ListSection, ...ListSection[]] = [
  {
    add: "Add a contact type",
    id: "contact-method-types",
    label: "Contact types",
    text: "The ways to reach someone. Drag to change the order they appear in.",
  },
  {
    add: "Add a label",
    id: "contact-labels",
    label: "Labels",
    text: "What tells two numbers or addresses apart, such as Home and Work.",
  },
  {
    add: "Add a relationship",
    id: "relationship-types",
    label: "Relationships",
    text:
      "What one person is to another, and the other way round. Drag to change the order they appear in.",
  },
  {
    add: "Add a tag",
    id: "tags",
    label: "Tags",
    text: "Words you give to people, to find them together.",
  },
  {
    add: "Add an activity",
    id: "activity-types",
    label: "Activities",
    text: "What you do with people. Drag to change the order they appear in.",
  },
  {
    add: "Add a life event",
    id: "life-event-types",
    label: "Life events",
    text:
      "What happens in someone’s life. Drag to change the order they appear in.",
  },
  {
    id: "emotion-options",
    label: "Feelings",
    text: "How a conversation felt. This list is the same for everyone.",
  },
  {
    id: "pet-categories",
    label: "Pets",
    text: "Which animal a pet is. This list is the same for everyone.",
  },
  {
    add: "Add a gender",
    id: "gender-options",
    label: "Genders",
    text:
      "What someone’s gender can be. Drag to change the order they appear in.",
  },
  {
    add: "Add a reminder",
    id: "reminder-rules",
    label: "Reminders",
    text:
      "How long before an important date you are reminded of it. On the day itself you always are.",
  },
  {
    id: "profile-modules",
    label: "Person sections",
    text: "What a person’s page shows. What you hide is kept.",
  },
];

export { SECTIONS as LIST_SECTIONS };

/** The list a `?section=` query names, or the first one. */
export function sectionFrom(search: string): ListSection {
  const id = new URLSearchParams(search).get("section");
  return SECTIONS.find((section) => section.id === id) ?? SECTIONS[0];
}

export function sectionHref(section: ListSection): string {
  return `/app/settings/personalization?section=${section.id}`;
}
