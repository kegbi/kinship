/**
 * What a member writes down about one contact, and what each kind sends.
 *
 * All four kinds share one draft, so changing the kind keeps the words, the
 * people, and the day. The first line is the title: for a meeting it is sent
 * as one, for a message it is sent as one when more follows, and a note or a
 * call keeps its text whole because the reader derives the title from it.
 */

import type { InteractionInput } from "../../../../../packages/contracts/generated/auth-client.ts";
import type { AvatarDescriptor } from "@/components/ui/avatar.tsx";
import { instantAt } from "../../lib/when.ts";
import type { ContactKind } from "./openers.ts";

export interface Choice {
  readonly id: string;
  readonly name: string;
}

export interface PersonChoice extends Choice {
  readonly avatar?: AvatarDescriptor | undefined;
}

export type When =
  | { readonly is: "now" | "yesterday" }
  /** `at` is what a `datetime-local` field holds, in the member's zone. */
  | { readonly at: string; readonly is: "date" };

export interface ContactDraft {
  /** Only for a meeting. */
  readonly category?: Choice | undefined;
  /** Only for a message: what it was sent with. */
  readonly channel?: Choice | undefined;
  /** For a call or a meeting. */
  readonly feelings: readonly Choice[];
  /** They called or wrote; otherwise the member did. */
  readonly fromThem: boolean;
  readonly kind: ContactKind;
  readonly people: readonly PersonChoice[];
  /** Only for a note: kept at the top of the person's page and on Today. */
  readonly pinned: boolean;
  readonly when: When;
  readonly words: string;
}

export type DraftProblem = "people" | "task" | "when" | "words";

export const DRAFT_PROBLEMS: Readonly<Record<DraftProblem, string>> = {
  people: "Choose who it was with.",
  task: "Write what comes next, or choose no date.",
  when: "Pick a day and time that have already been.",
  words: "Write something first.",
};

/** A meeting can have many people; the other kinds are with one. */
export function peopleLimit(kind: ContactKind): number {
  return kind === "activity" ? 50 : 1;
}

export function newDraft(
  kind: ContactKind,
  people: readonly PersonChoice[] = [],
): ContactDraft {
  return {
    feelings: [],
    fromThem: false,
    kind,
    people: people.slice(0, peopleLimit(kind)),
    pinned: false,
    when: { is: "now" },
    words: "",
  };
}

export function withKind(draft: ContactDraft, kind: ContactKind): ContactDraft {
  return { ...draft, kind, people: draft.people.slice(0, peopleLimit(kind)) };
}

/** The longest title the API keeps. */
const TITLE_LIMIT = 500;

/** The first line, and everything after it. */
export function splitWords(
  words: string,
): { readonly rest: string; readonly title: string } {
  const text = words.trim();
  const end = text.indexOf("\n");
  const title = (end < 0 ? text : text.slice(0, end)).trim();
  const rest = end < 0 ? "" : text.slice(end + 1).trim();
  if (title.length <= TITLE_LIMIT) return { rest, title };
  // One long paragraph: its beginning names it, and nothing of it is lost.
  const cut = title.slice(0, TITLE_LIMIT - 1);
  return { rest: text, title: `${cut.slice(0, cut.lastIndexOf(" ")) || cut}…` };
}

const DAY_MS = 86_400_000;

function instantOf(
  when: When,
  timeZone: string,
  now: Date,
): string | undefined {
  if (when.is === "date") {
    const at = instantAt(when.at, timeZone);
    return at && Date.parse(at) <= now.getTime() ? at : undefined;
  }
  const back = when.is === "yesterday" ? DAY_MS : 0;
  return new Date(now.getTime() - back).toISOString();
}

/** What is still missing before this can be saved. */
export function draftProblem(
  draft: ContactDraft,
  timeZone: string,
  now = new Date(),
): DraftProblem | undefined {
  if (draft.people.length === 0) return "people";
  if (draft.kind === "note") {
    return draft.words.trim() ? undefined : "words";
  }
  return instantOf(draft.when, timeZone, now) ? undefined : "when";
}

const ids = (choices: readonly Choice[]) => choices.map(({ id }) => id);

function messageParts(
  words: string,
): { readonly content?: string; readonly title?: string } {
  const { rest, title } = splitWords(words);
  if (!title) return {};
  return rest && rest !== words.trim()
    ? { content: rest, title }
    : { content: words.trim() };
}

/** What a complete draft (`draftProblem` found nothing) sends. */
export function contactInput(
  draft: ContactDraft,
  requestId: string,
  timeZone: string,
  now = new Date(),
): InteractionInput {
  const personId = draft.people[0]!.id;
  const words = draft.words.trim();
  if (draft.kind === "note") {
    return {
      body: words,
      ...(draft.pinned ? { isFavorited: true } : {}),
      kind: "note",
      personId,
      requestId,
    };
  }
  const at = instantOf(draft.when, timeZone, now)!;
  const feelings = draft.feelings.length
    ? { emotionIds: ids(draft.feelings) }
    : {};
  if (draft.kind === "call") {
    return {
      calledAt: at,
      contactWasCaller: draft.fromThem,
      ...(words ? { content: words } : {}),
      ...feelings,
      kind: "call",
      personId,
      requestId,
    };
  }
  if (draft.kind === "conversation") {
    const { content, title } = messageParts(words);
    return {
      ...(draft.channel ? { channelTypeId: draft.channel.id } : {}),
      happenedAt: at,
      kind: "conversation",
      ...(content
        ? {
          messages: [{
            content,
            direction: draft.fromThem ? "inbound" : "outbound",
            writtenAt: at,
          }],
        }
        : {}),
      personId,
      requestId,
      ...(title ? { title } : {}),
    };
  }
  const { rest, title } = splitWords(words);
  return {
    ...(draft.category ? { activityTypeId: draft.category.id } : {}),
    ...(rest ? { description: rest } : {}),
    ...feelings,
    happenedAt: at,
    kind: "activity",
    participantIds: ids(draft.people),
    requestId,
    summary: title || draft.category?.name || "Met up",
  };
}
