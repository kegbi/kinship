/**
 * The person rail in one read (AUD-Q3, FEQ-04 step 4).
 *
 * The person page opens on twelve sections, and each would cost the page a
 * request of its own: the seven profile facts, the relationships with their
 * types, the important dates, the reminders, the open tasks, and the favorite
 * notes. This composes the first page of each from the module that owns it,
 * through that module's public read — the same use case, with the same actor,
 * the same permission and visibility checks, and the same cursors its own
 * endpoint answers with — so the composition can neither widen nor narrow
 * what a member sees, and a module's rules stay written once. The favorite
 * notes are the exception: no module lists one person's, so this read model
 * reads them itself, for the actor the person read has just admitted.
 *
 * Each section answers on its own. A module that hides a section (a profile
 * module the workspace turned off) makes it `hidden`; a module that refuses
 * the actor makes it `forbidden`, so the page draws the refusal its own read
 * would have met (REL-127); a module that fails or cannot find the person
 * makes it `unavailable`. The sections beside it still answer. The task list
 * serves the whole workspace and knows nothing of a person's sections, so the
 * caller names the ones the workspace turned off; a hidden one is not read.
 *
 * The reads run one after another. Each takes a pooled connection for its own
 * transaction, and the pool is small (`DATABASE_POOL_MAX`), so one page open
 * must not hold most of it at once.
 *
 * Nothing here writes: every later page, refresh, and mutation still goes to
 * the owning module's own endpoint.
 */

import type {
  ImportantDateManagement,
  ProfileFactManagement,
} from "../../../modules/people/public.ts";
import type { InteractionParticipant } from "../../../modules/interactions/public.ts";
import type {
  ReminderManagement,
  TaskManagement,
} from "../../../modules/planning/public.ts";
import type { RelationshipManagement } from "../../../modules/relationships/public.ts";
import type { PersonProfileActor } from "./get_person_profile.ts";

/** The profile fact sections the rail shows, in rail order. */
export const PERSON_RAIL_FACT_SECTIONS = [
  "contact-methods",
  "addresses",
  "first-meeting",
  "work",
  "food-preferences",
  "pets",
  "tags",
] as const;

export type PersonRailFactSection = typeof PERSON_RAIL_FACT_SECTIONS[number];

/**
 * One rail section, as the person page receives it. Only a section whose
 * module the workspace can turn off is ever `hidden`: the profile facts, the
 * relationships, the tasks, and the favorite notes.
 */
export type PersonRailSection<Value> =
  | { readonly status: "ready"; readonly value: Value }
  | { readonly status: "forbidden" | "unavailable" };
export type PersonRailHideableSection<Value> =
  | PersonRailSection<Value>
  | { readonly status: "hidden" };

type Answer<Read extends (...args: never[]) => Promise<unknown>> = Awaited<
  ReturnType<Read>
>;

type FactAnswer = Answer<ProfileFactManagement["list"]>;
type DateAnswer = Answer<ImportantDateManagement["list"]>;
type RelationshipAnswer = Answer<RelationshipManagement["list"]>;
type RelationshipTypeAnswer = Answer<RelationshipManagement["listTypes"]>;
type ReminderAnswer = Answer<ReminderManagement["listPerson"]>;
type TaskAnswer = Answer<TaskManagement["list"]>;

export type PersonRailFacts = Extract<
  FactAnswer,
  { readonly records: readonly unknown[] }
>;
export type PersonRailImportantDates = Extract<
  DateAnswer,
  { readonly dates: readonly unknown[] }
>;
export interface PersonRailRelationships {
  readonly list: Extract<
    RelationshipAnswer,
    { readonly relationships: readonly unknown[] }
  >;
  readonly types: Extract<
    RelationshipTypeAnswer,
    { readonly options: readonly unknown[] }
  >;
}
export type PersonRailReminders = Extract<
  ReminderAnswer,
  { readonly status: "ready" }
>;
export type PersonRailTasks = Extract<
  TaskAnswer,
  { readonly status: "ready" }
>;

/** One of a person's favorite notes, in the shape every note is listed in. */
export interface PersonFavoriteNote {
  readonly body: string;
  readonly createdAt: string;
  readonly id: string;
  readonly isFavorited: true;
  readonly kind: "note";
  readonly participants: readonly [InteractionParticipant];
  /** The revision an edit or a removal names. */
  readonly updatedAt: string;
}
export interface PersonRailNotes {
  readonly items: readonly PersonFavoriteNote[];
  readonly status: "ready";
}

export type PersonRail =
  & {
    readonly [Section in PersonRailFactSection]: PersonRailHideableSection<
      PersonRailFacts
    >;
  }
  & {
    readonly "important-dates": PersonRailSection<PersonRailImportantDates>;
    readonly notes: PersonRailHideableSection<PersonRailNotes>;
    readonly relationships: PersonRailHideableSection<
      PersonRailRelationships
    >;
    readonly reminders: PersonRailSection<PersonRailReminders>;
    readonly tasks: PersonRailHideableSection<PersonRailTasks>;
  };

/** The person's favorite notes, newest first; this read model's own read. */
export interface PersonFavoriteNotes {
  listFavoriteNotes(
    command: PersonProfileActor & {
      readonly limit: number;
      readonly personId: string;
    },
  ): Promise<readonly PersonFavoriteNote[]>;
}

/**
 * The owning modules' public reads the rail is composed from. The actor is
 * passed through as the request resolved it, so a read that trusts the
 * request's admission still does.
 */
export interface PersonRailSources {
  readonly facts: Pick<ProfileFactManagement, "list">;
  readonly importantDates: Pick<ImportantDateManagement, "list">;
  readonly notes: PersonFavoriteNotes;
  readonly relationships: Pick<RelationshipManagement, "list" | "listTypes">;
  readonly reminders: Pick<ReminderManagement, "listPerson">;
  readonly tasks: Pick<TaskManagement, "list">;
}

/**
 * The first page's size for the paged sections: the contract's default page,
 * which their own endpoints read when the page asks for none (relationships
 * and reminders).
 */
export const PERSON_RAIL_PAGE = 20;
/** How many open tasks the rail carries: the largest page their list gives. */
export const PERSON_RAIL_TASKS = 50;
/** How many favorite notes the rail carries. */
export const PERSON_RAIL_NOTES = 8;

const HIDDEN = { status: "hidden" } as const;
const FORBIDDEN = { status: "forbidden" } as const;
const UNAVAILABLE = { status: "unavailable" } as const;

/** A section whose read threw is unavailable; the others still answer. */
async function section<Section>(
  read: () => Promise<Section>,
): Promise<Section | typeof UNAVAILABLE> {
  try {
    return await read();
  } catch {
    return UNAVAILABLE;
  }
}

function facts(answer: FactAnswer): PersonRailHideableSection<PersonRailFacts> {
  if (answer.status === "forbidden") return FORBIDDEN;
  if (answer.status === "hidden") return HIDDEN;
  return answer.status === "ready" || answer.status === "archived"
    ? { status: "ready", value: answer }
    : UNAVAILABLE;
}

function importantDates(
  answer: DateAnswer,
): PersonRailSection<PersonRailImportantDates> {
  if (answer.status === "forbidden") return FORBIDDEN;
  return answer.status === "ready" || answer.status === "archived"
    ? { status: "ready", value: answer }
    : UNAVAILABLE;
}

function relationships(
  list: RelationshipAnswer,
  types: RelationshipTypeAnswer,
): PersonRailHideableSection<PersonRailRelationships> {
  if (list.status === "forbidden" || types.status === "forbidden") {
    return FORBIDDEN;
  }
  if (list.status === "hidden" || types.status === "hidden") return HIDDEN;
  return (list.status === "ready" || list.status === "archived") &&
      types.status === "ready"
    ? { status: "ready", value: { list, types } }
    : UNAVAILABLE;
}

function reminders(
  answer: ReminderAnswer,
): PersonRailSection<PersonRailReminders> {
  if (answer.status === "forbidden") return FORBIDDEN;
  if (answer.status !== "ready") return UNAVAILABLE;
  return { status: "ready", value: answer };
}

function tasks(answer: TaskAnswer): PersonRailHideableSection<PersonRailTasks> {
  if (answer.status === "forbidden") return FORBIDDEN;
  if (answer.status !== "ready") return UNAVAILABLE;
  return { status: "ready", value: answer };
}

/** `hidden` names the profile sections the workspace turned off. */
export function createPersonRail(sources: PersonRailSources) {
  return async (
    actor: Parameters<PersonRailSources["facts"]["list"]>[0],
    personId: string,
    hidden: ReadonlySet<string>,
  ): Promise<PersonRail> => {
    const factSections: Partial<
      Record<PersonRailFactSection, PersonRailHideableSection<PersonRailFacts>>
    > = {};
    for (const id of PERSON_RAIL_FACT_SECTIONS) {
      factSections[id] = await section(async () =>
        facts(await sources.facts.list(actor, personId, id))
      );
    }
    const relationshipSection = await section(async () => {
      const list = await sources.relationships.list(actor, personId, {
        limit: PERSON_RAIL_PAGE,
      });
      // A hidden or refused list needs no vocabulary beside it.
      if (list.status === "forbidden") return FORBIDDEN;
      if (list.status === "hidden") return HIDDEN;
      return relationships(list, await sources.relationships.listTypes(actor));
    });
    const dateSection = await section(async () =>
      importantDates(await sources.importantDates.list(actor, personId))
    );
    const reminderSection = await section(async () =>
      reminders(
        await sources.reminders.listPerson(actor, personId, {
          limit: PERSON_RAIL_PAGE,
        }),
      )
    );
    const taskSection = hidden.has("tasks")
      ? HIDDEN
      : await section(async () =>
        tasks(
          await sources.tasks.list(actor, {
            limit: PERSON_RAIL_TASKS,
            personId,
            status: "open",
          }),
        )
      );
    const noteSection = hidden.has("notes") ? HIDDEN : await section(
      async (): Promise<PersonRail["notes"]> => ({
        status: "ready",
        value: {
          items: await sources.notes.listFavoriteNotes({
            ...actor,
            limit: PERSON_RAIL_NOTES,
            personId,
          }),
          status: "ready",
        },
      }),
    );
    return {
      ...(factSections as Record<
        PersonRailFactSection,
        PersonRailHideableSection<PersonRailFacts>
      >),
      "important-dates": dateSection,
      notes: noteSection,
      relationships: relationshipSection,
      reminders: reminderSection,
      tasks: taskSection,
    };
  };
}
