/**
 * Adding people, without the screen: the names a member typed, what is sent
 * for them, and one phone number or email kept with a new person. The form
 * for one person and the first names in an empty workspace both use it.
 *
 * Kinship never invents a name. One word is a first name, and somebody whose
 * first name nobody typed is marked as not fully known, which is also what the
 * API asks for.
 */

import {
  type ApiResult,
  createPerson,
  createProfileFact,
  listPeople,
  listProfileFacts,
  type PeopleDirectoryPerson,
  type PersonIdentity,
  type PersonInput,
  type ProfileFactSection,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { settle } from "../../../islands/core/index.ts";

/** A person's names, as typed. */
export interface Names {
  readonly familyName?: string;
  readonly givenName?: string;
  readonly middleName?: string;
  readonly nickname?: string;
}

/** "John Doe" is John, of the Does; one word is a first name. */
export function splitName(
  words: string,
): { readonly familyName: string; readonly givenName: string } {
  const [givenName = "", ...rest] = words.trim().split(/\s+/);
  return { familyName: rest.join(" "), givenName };
}

/**
 * What creates them, or nothing when no name says who they are. `unsure` is
 * the member saying that these are not all of their names.
 */
export function personInput(
  names: Names,
  unsure = false,
): PersonInput | undefined {
  const familyName = names.familyName?.trim();
  const givenName = names.givenName?.trim() ?? "";
  const middleName = names.middleName?.trim();
  const nickname = names.nickname?.trim();
  if (!givenName && !familyName && !nickname) return undefined;
  return {
    ...(familyName ? { familyName } : {}),
    givenName,
    isPartial: unsure || !givenName,
    ...(middleName ? { middleName } : {}),
    ...(nickname ? { nickname } : {}),
  };
}

export interface Added {
  /** Their page. */
  readonly next: string;
  readonly person: PersonIdentity;
}

/**
 * Creates someone. A name that is already here is an answer, not a failure:
 * the member then says whether this is somebody else (`duplicateOverride`).
 */
export async function addPerson(
  input: PersonInput,
  workspaceId: string,
): Promise<ApiResult<Added | "here">> {
  const answer = await createPerson(input, workspaceId);
  return !answer.ok && answer.problem.code === "possible_duplicate"
    ? { ok: true, value: "here" }
    : answer;
}

const same = (left = "", right = "") =>
  left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();

/**
 * The people who already have exactly these names. The API only says that
 * there is one, so they are looked up by the name fewest others share.
 */
export async function sameNamed(
  input: PersonInput,
  workspaceId: string,
): Promise<readonly PeopleDirectoryPerson[]> {
  const search = input.familyName || input.nickname || input.givenName;
  const found = await settle(() =>
    listPeople({ limit: 50, ...(search ? { search } : {}) }, workspaceId)
  );
  return (found.data?.people ?? []).filter((person) =>
    same(person.givenName, input.givenName) &&
    same(person.familyName, input.familyName) &&
    same(person.nickname, input.nickname)
  ).slice(0, 3);
}

/** Whether words could be an email address or a phone number. */
export function looksLikeContact(value: string): boolean {
  return /^\S+@\S+$/.test(value) || /^[+(]?\d.*\d$/.test(value);
}

/**
 * The workspace's own contact type for a value. The API names the types and
 * says nothing else about them, so the name decides.
 */
function contactType(
  options: ProfileFactSection["options"],
  value: string,
): string | undefined {
  const names = value.includes("@") ? [/mail/i] : [/mobile|cell/i, /phone/i];
  const types = options.filter(({ kind }) => kind === "contact-type");
  for (const name of names) {
    const found = types.find((type) => name.test(type.name));
    if (found) return found.id;
  }
  return undefined;
}

/**
 * Keeps a phone number or an email with a new person. What they already have
 * is read first, so asking again after an answer got lost finds it saved
 * instead of saving it twice.
 */
export async function keepContact(
  personId: string,
  value: string,
  workspaceId: string,
): Promise<ApiResult<"kept">> {
  const known = await listProfileFacts(personId, "contact-methods", {
    includeOptions: true,
  }, workspaceId);
  if (!known.ok) return known;
  const { options, personUpdatedAt, records } = known.value;
  const kept = records.some((record) =>
    record.value.section === "contact-methods" && record.value.value === value
  );
  if (kept) return { ok: true, value: "kept" };
  const typeId = contactType(options, value);
  if (!typeId) {
    const kind = value.includes("@") ? "an email" : "a phone number";
    return {
      ok: false,
      problem: {
        code: "contact_type_missing",
        detail: `None of your contact types is for ${kind}.`,
        status: 409,
        title: "No contact type",
        type: "about:blank",
      },
    };
  }
  const answer = await createProfileFact(personId, "contact-methods", {
    expectedPersonUpdatedAt: personUpdatedAt,
    isPrimary: true,
    labelIds: [],
    section: "contact-methods",
    typeId,
    value,
  }, workspaceId);
  return answer.ok ? { ok: true, value: "kept" } : answer;
}
