/**
 * What a person's answer leaves out: every page of a list after the first,
 * and the name of who introduced them. Hardly anybody has more than a page, so
 * the rest is read right away instead of waiting behind a button in each block.
 */

import {
  type ApiResult,
  getPersonIdentity,
  listPersonReminders,
  listProfileFacts,
  listRelationships,
  listTasks,
  type PersonRail,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { settle } from "../../islands/core/index.ts";
import type { Member } from "../../lib/member.ts";
import { displayPersonName } from "../../lib/person-name.ts";
import { factsOf } from "./facts.ts";

/** The kinds of detail somebody can have many of. */
const LISTS = ["addresses", "contact-methods", "pets", "work"] as const;

/** `first` and every page after it, or nothing when one of them didn’t come. */
async function whole<Page extends { readonly nextCursor?: string }>(
  first: Page,
  read: (cursor: string) => Promise<ApiResult<Page>>,
  join: (before: Page, page: Page) => Page,
): Promise<Page | undefined> {
  let all = first;
  while (all.nextCursor) {
    const { nextCursor } = all;
    const answer = await settle(() => read(nextCursor));
    if (!answer.data) return undefined;
    all = join(all, answer.data);
  }
  return all;
}

type Part = PersonRail[keyof PersonRail];
type Value<Answer extends Part> = Extract<
  Answer,
  { readonly status: "ready" }
>["value"];

/** The part with its list made whole; half a list would look like all of it. */
async function complete<Answer extends Part>(
  answer: Answer,
  make: (value: Value<Answer>) => Promise<Value<Answer> | undefined>,
): Promise<
  Exclude<Answer, { readonly status: "ready" }> | {
    readonly status: "ready";
    readonly value: Value<Answer>;
  } | { readonly status: "unavailable" }
> {
  if (answer.status !== "ready") {
    return answer as Exclude<Answer, { readonly status: "ready" }>;
  }
  const value = await make(answer.value as Value<Answer>);
  return value ? { status: "ready", value } : { status: "unavailable" };
}

/** How you met, with the name of who introduced you beside their id. */
async function withIntroducer(
  answer: PersonRail["first-meeting"],
  { nameOrder, workspaceId }: Member,
): Promise<PersonRail["first-meeting"]> {
  if (answer.status !== "ready") return answer;
  const [record] = factsOf(answer.value.records, "first-meeting");
  const id = record?.value.introducedByPersonId;
  if (!id) return answer;
  const { data } = await settle(() => getPersonIdentity(id, workspaceId));
  if (!data) return answer;
  const name = displayPersonName(data.person, nameOrder);
  return {
    status: "ready",
    value: {
      ...answer.value,
      records: [{ ...record, selectedOptions: [{ id, name }] }],
    },
  };
}

export async function wholeRail(
  rail: PersonRail,
  personId: string,
  member: Member,
): Promise<PersonRail> {
  const { workspaceId } = member;
  const [facts, met, relationships, reminders, tasks] = await Promise.all([
    Promise.all(LISTS.map(async (section) =>
      [
        section,
        await complete(rail[section], (value) =>
          whole(
            value,
            (cursor) =>
              listProfileFacts(personId, section, { cursor }, workspaceId),
            (before, page) => ({
              ...page,
              options: before.options,
              records: [...before.records, ...page.records],
            }),
          )),
      ] as const
    )),
    withIntroducer(rail["first-meeting"], member),
    complete(rail.relationships, async (value) => {
      const list = await whole(
        value.list,
        (cursor) => listRelationships(personId, { cursor }, workspaceId),
        (before, page) => ({
          ...page,
          relationships: [...before.relationships, ...page.relationships],
        }),
      );
      return list && { ...value, list };
    }),
    complete(rail.reminders, (value) =>
      whole(
        value,
        (cursor) => listPersonReminders(personId, workspaceId, { cursor }),
        (before, page) => ({
          ...page,
          cadences: before.cadences,
          reminders: [...before.reminders, ...page.reminders],
        }),
      )),
    complete(rail.tasks, (value) =>
      whole(
        value,
        (cursor) =>
          listTasks({ cursor, personId, status: "open" }, workspaceId),
        (before, page) => ({
          ...page,
          items: [...before.items, ...page.items],
        }),
      )),
  ]);
  return {
    ...rail,
    ...Object.fromEntries(facts),
    "first-meeting": met,
    relationships,
    reminders,
    tasks,
  };
}
