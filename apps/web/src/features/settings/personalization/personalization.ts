/**
 * What the lists page works out without drawing anything: how an entry is
 * called and how much it is used, what a new order has to save, what a form
 * means for its list, and what a refusal says.
 */

import type {
  ContactMethodKind,
  PersonalizationEntry,
  PersonalizationSection,
  ProblemDetails,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

/** What a contact type can be; an import files by it. */
export const KINDS: readonly (readonly [ContactMethodKind, string])[] = [
  ["email", "Email"],
  ["phone", "Phone"],
  ["url", "Website"],
  ["im", "Chat"],
  ["social", "Social profile"],
  ["username", "Username"],
  ["custom", "Something else"],
];

/** A relationship with two different sides is called by both of them. */
export function nameOf(entry: PersonalizationEntry): string {
  return entry.forwardLabel && entry.forwardLabel === entry.reverseLabel
    ? entry.forwardLabel
    : entry.name;
}

/** How much an entry is used, for the lists where that is counted. */
export function usage(
  section: PersonalizationSection,
  count: number,
): string | undefined {
  if (section === "profile-modules" || section === "reminder-rules") return;
  if (count === 0) return "Not used yet";
  if (section === "tags" || section === "gender-options") {
    return count === 1 ? "1 person" : `${count} people`;
  }
  return count === 1 ? "Used once" : `Used ${count} times`;
}

/** The list as `order` names it, with what it does not name yet at the end. */
export function inOrder(
  entries: readonly PersonalizationEntry[],
  order: readonly string[],
): readonly PersonalizationEntry[] {
  const place = ({ id }: PersonalizationEntry) => {
    const at = order.indexOf(id);
    return at < 0 ? order.length : at;
  };
  return entries.slice().sort((one, other) => place(one) - place(other));
}

/**
 * A person's page shows tags as well, but the server lists that section only
 * once the workspace has it as an entry of its own. This stands for it until
 * it is hidden for the first time.
 */
export const TAGS_SECTION: PersonalizationEntry = {
  canDelete: false,
  capabilities: {
    delete: false,
    disable: true,
    editValue: false,
    rename: false,
    reorder: false,
    replace: false,
    setDefault: false,
  },
  id: "tags",
  isActive: true,
  isDefault: false,
  kind: "named",
  name: "Tags",
  readOnly: false,
  referenceCount: 0,
  sortOrder: 0,
  updatedAt: "",
};

export function isTagsSection({ name }: PersonalizationEntry): boolean {
  return name.toLowerCase() === TAGS_SECTION.id;
}

/** The person sections with the tags among them. */
export function withTags(
  entries: readonly PersonalizationEntry[],
): readonly PersonalizationEntry[] {
  return entries.some(isTagsSection) ? entries : [...entries, TAGS_SECTION];
}

/** Lists that are in order by themselves, by name or by days. */
const SORTED: readonly PersonalizationSection[] = [
  "contact-labels",
  "reminder-rules",
  "tags",
];

/** The highest place the server takes. */
const LAST_PLACE = 10_000;

/**
 * The entries that need another place for the list to read in `order`. The
 * places stay the ones the list has; where two entries share one, the later
 * ones make room.
 */
export function newPlaces(
  entries: readonly PersonalizationEntry[],
  order: readonly string[],
): readonly PersonalizationEntry[] {
  let last = -1;
  const places = entries.map(({ sortOrder }) => {
    last = Math.max(sortOrder, last + 1);
    return last;
  });
  return inOrder(entries, order).flatMap((entry, index) => {
    const sortOrder = last > LAST_PLACE ? index : places[index]!;
    return sortOrder === entry.sortOrder ? [] : [{ ...entry, sortOrder }];
  });
}

/** The place behind every other entry, for a new one that needs a place. */
export function lastPlace(
  section: PersonalizationSection,
  entries: readonly PersonalizationEntry[],
): { readonly sortOrder?: number } {
  if (SORTED.includes(section)) return {};
  const behind = Math.max(0, ...entries.map(({ sortOrder }) => sortOrder + 1));
  return { sortOrder: Math.min(LAST_PLACE, behind) };
}

export type Values = Readonly<Record<string, boolean | number | string>>;

/** What the fields of a list's form ask the server to save. */
export function valuesOf(
  section: PersonalizationSection,
  form: HTMLFormElement,
): Values {
  const data = new FormData(form);
  const text = (name: string) => (data.get(name) as string).trim();
  switch (section) {
    case "contact-method-types":
      return { contactKind: text("contactKind"), name: text("name") };
    case "relationship-types":
      return {
        forwardLabel: text("forwardLabel"),
        reverseLabel: text("reverseLabel"),
      };
    case "reminder-rules":
      return { daysBefore: Number(text("daysBefore")) };
    default:
      return { name: text("name") };
  }
}

const REFUSALS: Readonly<Record<string, string>> = {
  personalization_duplicate: "This list already has that one.",
  personalization_not_found: "It was already deleted.",
  personalization_replacement_conflict:
    "Someone has both of them, so one can’t stand in for the other. Choose another one, or change it for them first.",
  personalization_replacement_required:
    "It is in use. Choose what takes its place.",
  personalization_required_default: "This one can’t be deleted.",
  personalization_stale:
    "It was changed in the meantime. Look at it again, then try once more.",
  validation_failed: "This can’t be used here. Try another one.",
};

/** Why a change was not made; `failed` when the server gives no reason. */
export function refusal(
  problem: ProblemDetails | undefined,
  failed: string,
): string {
  if (problem?.code === "personalization_last_entry") return problem.detail;
  return REFUSALS[problem?.code ?? ""] ?? failed;
}
