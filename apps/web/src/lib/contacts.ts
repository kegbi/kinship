/**
 * How what happened with somebody reads: a note, a call, a message, a
 * meeting, or an event of their life.
 *
 * Every screen that shows one asks here, so an entry has the same title and
 * the same words on the person's page, on Today, and in the journal. The API
 * keeps a note or a call as one text; its first line is its title while it is
 * short enough to be one, and a long paragraph stays a paragraph.
 */

import type {
  Interaction,
  PersonTimelineItem,
  PersonTimelineKind,
} from "../../../../packages/contracts/generated/auth-client.ts";
import {
  callIcon,
  coffeeIcon,
  messageIcon,
  noteIcon,
  starIcon,
} from "./icons.ts";

export const CONTACT_ICONS: Readonly<Record<PersonTimelineKind, string>> = {
  activity: coffeeIcon,
  call: callIcon,
  conversation: messageIcon,
  "life-event": starIcon,
  note: noteIcon,
};

interface Named {
  readonly id: string;
  readonly name: string;
}

interface Message {
  readonly content: string;
  readonly direction: "inbound" | "outbound";
  readonly writtenAt: string;
}

export interface ContactEntry {
  /** When it happened, as an instant. */
  readonly at: string;
  readonly category?: Named | undefined;
  readonly channel?: Named | undefined;
  readonly feelings: readonly Named[];
  /** They called. */
  readonly fromThem?: boolean | undefined;
  readonly id: string;
  readonly kind: PersonTimelineKind;
  readonly messages: readonly Message[];
  readonly people: readonly Named[];
  readonly pinned: boolean;
  readonly text?: string | undefined;
  readonly title?: string | undefined;
  /** The revision an edit or a delete names. */
  readonly updatedAt?: string | undefined;
}

const named = (
  id: string | undefined,
  name: string | undefined,
): Named | undefined => name ? { id: id ?? "", name } : undefined;

export function entryOfTimeline(item: PersonTimelineItem): ContactEntry {
  return {
    at: item.occurredAt,
    category: named(item.activityTypeId, item.activityType),
    channel: named(item.channelTypeId, item.channelType),
    feelings: item.emotions ?? [],
    fromThem: item.contactWasCaller,
    id: item.id,
    kind: item.kind,
    messages: item.messages ?? [],
    people: item.participants ?? [],
    pinned: item.isFavorited ?? false,
    text: item.excerpt,
    title: item.title,
    updatedAt: item.updatedAt,
  };
}

export function entryOfInteraction(record: Interaction): ContactEntry {
  const shared = { id: record.id, updatedAt: record.updatedAt };
  const nothing = {
    feelings: [],
    messages: [],
    people: record.kind !== "activity" && record.person ? [record.person] : [],
    pinned: false,
  };
  switch (record.kind) {
    case "note":
      return {
        ...nothing,
        ...shared,
        at: record.createdAt,
        kind: "note",
        people: record.participants ?? nothing.people,
        pinned: record.isFavorited,
        text: record.body,
      };
    case "call":
      return {
        ...nothing,
        ...shared,
        at: record.calledAt,
        feelings: record.emotions,
        fromThem: record.contactWasCaller,
        kind: "call",
        text: record.content,
      };
    case "conversation":
      return {
        ...nothing,
        ...shared,
        at: record.happenedAt,
        channel: record.channelType,
        kind: "conversation",
        messages: record.messages,
        title: record.title,
      };
    case "activity":
      return {
        ...nothing,
        ...shared,
        at: record.happenedAt,
        category: named(undefined, record.activityType),
        feelings: record.emotions,
        kind: "activity",
        people: record.participants,
        text: record.description,
        title: record.summary,
      };
  }
}

/** The longest first line that still reads as a title. */
const TITLE_LENGTH = 120;

export interface Words {
  readonly text?: string;
  readonly title?: string;
}

export function firstLine(text: string | undefined): Words {
  const whole = text?.trim();
  if (!whole) return {};
  const end = whole.indexOf("\n");
  const line = (end < 0 ? whole : whole.slice(0, end)).trim();
  if (line.length > TITLE_LENGTH) return { text: whole };
  const rest = end < 0 ? "" : whole.slice(end + 1).trim();
  return rest ? { text: rest, title: line } : { title: line };
}

/** "Jane", "Jane and Chloé", "Jane, Chloé, and 3 more". */
export function peopleWords(names: readonly string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return names.length === 3
    ? `${names[0]}, ${names[1]}, and ${names[2]}`
    : `${names[0]}, ${names[1]}, and ${names.length - 2} more`;
}

export interface EntryWords extends Words {
  /** Quiet words after it: who else came, who called, how it felt. */
  readonly details: readonly string[];
  /** A talk of more than one message, each with who wrote it. */
  readonly messages?: readonly { readonly by: string; readonly text: string }[];
}

/**
 * The words of one entry. `about` is the person whose page it stands on: they
 * need no naming among those who came.
 */
export function entryWords(
  entry: ContactEntry,
  about: { readonly id?: string; readonly name: string },
): EntryWords {
  const felt = entry.feelings.map(({ name }) => name.toLowerCase());
  switch (entry.kind) {
    case "note":
      return { ...firstLine(entry.text), details: [] };
    case "call": {
      const words = firstLine(entry.text);
      const who = entry.fromThem ? `${about.name} called` : "You called";
      return words.title || words.text
        ? { ...words, details: [who, ...felt] }
        : {
          details: felt,
          title: entry.fromThem ? who : `You called ${about.name}`,
        };
    }
    case "conversation":
      return conversationWords(entry, about.name);
    case "activity": {
      const others = entry.people.filter(({ id }) => id !== about.id)
        .map(({ name }) => name);
      return {
        details: [
          ...(others.length ? [`with ${peopleWords(others)}`] : []),
          ...(entry.category ? [entry.category.name.toLowerCase()] : []),
          ...felt,
        ],
        ...(entry.text ? { text: entry.text } : {}),
        title: entry.title ?? "Met up",
      };
    }
    case "life-event":
      return {
        details: [],
        ...(entry.text ? { text: entry.text } : {}),
        title: entry.title ?? "Life event",
      };
  }
}

function conversationWords(entry: ContactEntry, name: string): EntryWords {
  const { channel, messages, title } = entry;
  const by = (message: Message) =>
    message.direction === "inbound" ? name : "You";
  const on = channel ? [`on ${channel.name}`] : [];
  const [only] = messages;
  if (!only) {
    return title ? { details: on, title } : {
      details: [],
      title: channel ? `Message on ${channel.name}` : "Message",
    };
  }
  if (messages.length > 1) {
    return {
      details: on,
      messages: messages.map((message) => ({
        by: by(message),
        text: message.content,
      })),
      title: title ?? `${messages.length} messages`,
    };
  }
  const wrote = [`${by(only)} wrote`, ...on];
  return title
    ? { details: wrote, text: `“${only.content}”`, title }
    : { ...firstLine(only.content), details: wrote };
}
