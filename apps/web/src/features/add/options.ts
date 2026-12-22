/**
 * What the forms offer to choose from. The kinds a workspace turned on and
 * the first of its feelings, categories, and channels are read once per
 * document, when a form first needs them; people and longer lists are looked
 * up as the member types.
 */

import {
  listCommunicationOptions,
  listInteractionOptions,
  listPeople,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { type ApiCall, settle } from "../../islands/core/index.ts";
import type { Member } from "../../lib/member.ts";
import { displayPersonName } from "../../lib/person-name.ts";
import type { Choice, PersonChoice } from "./contact-draft.ts";
import { CONTACT_KINDS } from "./kinds.ts";
import type { ContactKind } from "./openers.ts";

const PAGE_SIZE = 20;

export interface ContactOptions {
  readonly categories: readonly Choice[];
  readonly channels: readonly Choice[];
  readonly feelings: readonly Choice[];
  readonly kinds: readonly ContactKind[];
}

let read: {
  readonly answer: Promise<ContactOptions | undefined>;
  readonly workspaceId: string;
} | undefined;

async function load(workspaceId: string): Promise<ContactOptions | undefined> {
  const [meetings, talks] = await Promise.all([
    settle(() => listInteractionOptions({ limit: PAGE_SIZE }, workspaceId)),
    settle(() => listCommunicationOptions(workspaceId)),
  ]);
  if (!meetings.data || !talks.data) {
    read = undefined;
    return undefined;
  }
  const on = { ...meetings.data.availability, ...talks.data.availability };
  return {
    categories: meetings.data.activityTypes,
    channels: talks.data.channelTypes,
    feelings: meetings.data.emotions,
    kinds: CONTACT_KINDS.filter((kind) => on[kind]),
  };
}

export function contactOptions(
  workspaceId: string,
): Promise<ContactOptions | undefined> {
  if (read?.workspaceId !== workspaceId) {
    read = { answer: load(workspaceId), workspaceId };
  }
  return read.answer;
}

/** For tests: the next form reads the options again. */
export function forgetContactOptions(): void {
  read = undefined;
}

/** People by name; without one, those starred and then everyone. */
export function findPeople(member: Member) {
  return (search: string): ApiCall<readonly PersonChoice[]> => async () => {
    const answer = await listPeople({
      limit: PAGE_SIZE,
      ...(search ? { search } : { starredFirst: true }),
    }, member.workspaceId);
    return answer.ok
      ? {
        ok: true,
        value: answer.value.people.map((person) => ({
          ...(person.avatar ? { avatar: person.avatar } : {}),
          id: person.id,
          name: displayPersonName(person, member.nameOrder),
        })),
      }
      : answer;
  };
}

/** Feelings or categories by name. */
export function findOptions(member: Member, list: "categories" | "feelings") {
  return (search: string): ApiCall<readonly Choice[]> => async () => {
    if (!search) {
      const options = await contactOptions(member.workspaceId);
      if (options) return { ok: true, value: options[list] };
    }
    const answer = await listInteractionOptions({
      limit: PAGE_SIZE,
      ...(search
        ? list === "categories"
          ? { activityTypeSearch: search }
          : { emotionSearch: search }
        : {}),
    }, member.workspaceId);
    return answer.ok
      ? {
        ok: true,
        value: list === "categories"
          ? answer.value.activityTypes
          : answer.value.emotions,
      }
      : answer;
  };
}

/** What a message can be sent with; the whole list is short. */
export function findChannels(member: Member) {
  return (search: string): ApiCall<readonly Choice[]> => async () => {
    const options = await contactOptions(member.workspaceId);
    const wanted = search.toLocaleLowerCase();
    return {
      ok: true,
      value: (options?.channels ?? []).filter(({ name }) =>
        name.toLocaleLowerCase().includes(wanted)
      ),
    };
  };
}
