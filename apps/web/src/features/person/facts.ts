/**
 * What each fact in the column beside the history says: its icon, its words,
 * the quiet word at the end of its line, and where the words lead.
 */

import type {
  PersonPrimaryContactMethod,
  ProfileFactOption,
  ProfileFactRecord,
  ProfileFactSectionId,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  callIcon,
  mailIcon,
  messageIcon,
  petIcon,
  pinIcon,
  webIcon,
  workIcon,
} from "../../lib/icons.ts";
import { formatDay, sentence } from "../../lib/when.ts";

/** A record of one kind, its value narrowed with it. */
export type Fact<Section extends ProfileFactSectionId> = ProfileFactRecord & {
  readonly value: Extract<
    ProfileFactRecord["value"],
    { readonly section: Section }
  >;
};

/** Calls come first, then letters, then pages, then names in some app. */
const REACH = [callIcon, mailIcon, webIcon, messageIcon];

/** Where a record stands among the others of its kind. */
function placeOf({ value }: ProfileFactRecord): string {
  switch (value.section) {
    case "addresses":
      return `${Number(!value.isPrimary)} ${addressWords(value)}`;
    case "contact-methods":
      return `${REACH.indexOf(contactIcon(contactHref(value.value)))} ${
        Number(!value.isPrimary)
      } ${value.value}`;
    case "pets":
      return value.name ?? "\uffff";
    case "work":
      return value.title;
    default:
      return "";
  }
}

/**
 * The records of one kind. The server answers them by when each was last
 * changed, so a line would move away from whoever just changed it; here what
 * to use first is first, and the rest keeps its place.
 */
export function factsOf<Section extends ProfileFactSectionId>(
  records: readonly ProfileFactRecord[],
  section: Section,
): readonly Fact<Section>[] {
  return records
    .filter((record): record is Fact<Section> =>
      record.value.section === section
    )
    .map((record) => ({ place: placeOf(record), record }))
    .sort((left, right) => left.place.localeCompare(right.place))
    .map(({ record }) => record);
}

export interface FactLine {
  /** Where the words lead: a call, a letter, a page, a map. */
  readonly href?: string | undefined;
  readonly icon: string;
  readonly note?: string | undefined;
  /** The note in full, where it is a short form. */
  readonly noteTitle?: string | undefined;
  /** What somebody wrote about it. */
  readonly said?: string | undefined;
  readonly text: string;
}

const named = (
  options: readonly ProfileFactOption[],
  id: string | undefined,
): string | undefined => options.find((option) => option.id === id)?.name;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const PHONE = /^\+?[\d\s().\-/]{5,}$/u;

/** Whether it opens a page; anything else that is written is only text. */
export const isWebAddress = (text: string): boolean =>
  /^https?:\/\//iu.test(text.trim());

/** Where a contact leads when the server did not say: by how it is written. */
function contactHref(value: string): string | undefined {
  const text = value.trim();
  if (EMAIL.test(text)) return `mailto:${text}`;
  if (isWebAddress(text)) return text;
  return PHONE.test(text)
    ? `tel:${text.replaceAll(/[^\d+]/gu, "")}`
    : undefined;
}

function contactIcon(href: string | undefined): string {
  if (href?.startsWith("mailto:")) return mailIcon;
  if (href?.startsWith("tel:")) return callIcon;
  return href ? webIcon : messageIcon;
}

/** Which kind of contact something looks like, by how it is written. */
export function contactTypeFor(
  value: string,
  types: readonly { readonly id: string; readonly name: string }[],
): string | undefined {
  const text = value.trim();
  const type = (words: RegExp) =>
    types.find(({ name }) => words.test(name))?.id;
  if (EMAIL.test(text)) return type(/mail/iu);
  if (PHONE.test(text)) return type(/mobile|cell/iu) ?? type(/phone/iu);
  const host =
    /^(?:https?:\/\/)?(?:www\.)?([a-z\d-]+(?:\.[a-z\d-]+)+)(?:\/|$)/iu
      .exec(text)?.[1]?.toLowerCase();
  if (!host) return undefined;
  const short = SHORT_HOSTS[host];
  return types.find(({ name }) =>
    short ? short === name.toLowerCase() : host.startsWith(
      `${name.toLowerCase().replaceAll(/\s/gu, "")}.`,
    )
  )?.id ?? type(/web|site|link$/iu);
}

const SHORT_HOSTS: Readonly<Record<string, string>> = {
  "signal.me": "signal",
  "t.me": "telegram",
  "wa.me": "whatsapp",
};

/** What pressing a contact does, in a menu. */
export function contactVerb(href: string): string {
  if (href.startsWith("mailto:")) return "Write an email";
  return href.startsWith("tel:") ? "Call" : "Open";
}

/**
 * The lines for every way to reach somebody. The icon says what a line is;
 * its type is added only where that is not enough: for a chat name, and where
 * two lines have the same icon. A label the member gave always stands there.
 */
export function contactLines(
  contacts: readonly Fact<"contact-methods">[],
  options: readonly ProfileFactOption[],
  primary: readonly PersonPrimaryContactMethod[] = [],
): readonly FactLine[] {
  const lines = contacts.map((contact) => {
    const { labelIds, notes, typeId, value } = contact.value;
    const all = [...options, ...(contact.selectedOptions ?? [])];
    const href = primary.find(({ id }) => id === contact.id)?.href ??
      contactHref(value);
    return {
      href,
      icon: contactIcon(href),
      labels: labelIds.map((id) => named(all, id)).filter(Boolean).join(", "),
      said: notes,
      text: value,
      type: named(all, typeId),
    };
  });
  return lines.map(({ labels, type, ...line }) => {
    const alone = line.icon !== messageIcon &&
      lines.filter(({ icon }) => icon === line.icon).length === 1;
    return { ...line, note: labels || (alone ? undefined : type) };
  });
}

/** Where it is, as one writes it on a line. */
function addressWords(address: Fact<"addresses">["value"]): string {
  const { city, country, postalCode, region, street } = address;
  return [street, city, region, postalCode, country].filter(Boolean)
    .join(", ");
}

export function addressLine(
  address: Fact<"addresses">,
  options: readonly ProfileFactOption[],
): FactLine {
  const { displayName, labelIds } = address.value;
  const all = [...options, ...(address.selectedOptions ?? [])];
  const place = addressWords(address.value);
  // What the place is called, and the labels that say something else.
  const names = new Set(
    [place && displayName, ...labelIds.map((id) => named(all, id))]
      .filter(Boolean),
  );
  return {
    href: place
      ? `https://www.openstreetmap.org/search?query=${
        encodeURIComponent(place)
      }`
      : undefined,
    icon: pinIcon,
    note: [...names].join(", ") || undefined,
    text: place || displayName || "Address",
  };
}

/** "Product designer at Acme Studio", and the years it lasted. */
export function workLine(
  work: Fact<"work">,
  locale: string,
): FactLine {
  const { description, endOn, isCurrent, organizationName, startOn, title } =
    work.value;
  const lasted = (day: (day: string) => string) =>
    startOn && endOn
      ? `${day(startOn)}–${day(endOn)}`
      : endOn
      ? `until ${day(endOn)}`
      : startOn
      ? `since ${day(startOn)}`
      : undefined;
  return {
    icon: workIcon,
    note: lasted((day) => formatDay(day, locale, { year: "numeric" })) ??
      (isCurrent ? undefined : "before"),
    noteTitle: lasted((day) => formatDay(day, locale, { dateStyle: "long" })),
    said: description,
    text: organizationName ? `${title} at ${organizationName}` : title,
  };
}

/** What they do now first, then what they did, latest first. */
export function latestWorkFirst(
  work: readonly Fact<"work">[],
): readonly Fact<"work">[] {
  const key = ({ value }: Fact<"work">) =>
    value.isCurrent || !value.endOn ? `9${value.startOn ?? ""}` : value.endOn;
  return [...work].sort((left, right) => key(left) < key(right) ? 1 : -1);
}

/** The kinds of animal come as short keys, such as `small_animal`. */
export function kindWords(name: string): string {
  return sentence(name.replaceAll("_", " "));
}

export function petLine(
  pet: Fact<"pets">,
  options: readonly ProfileFactOption[],
): FactLine {
  const key = named(
    [...options, ...(pet.selectedOptions ?? [])],
    pet.value.categoryId,
  );
  const kind = key && kindWords(key);
  return {
    icon: petIcon,
    note: pet.value.name ? kind : undefined,
    said: pet.value.notes,
    text: pet.value.name ?? kind ?? "Pet",
  };
}
