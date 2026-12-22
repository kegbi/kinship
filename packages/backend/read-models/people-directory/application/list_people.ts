import type { Clock } from "../../../shared-kernel/clock.ts";
import type { TransactionScope } from "../../../shared-kernel/transaction.ts";
import type { Failure } from "../../../shared-kernel/result.ts";
import { isUuid } from "../../../shared-kernel/validation.ts";
import {
  actorMayRead,
  type ActorRevalidation,
} from "../../../modules/workspaces/public.ts";
import type { PersonAvatarRecord } from "../../../modules/people/public.ts";
import type { CadenceUnit } from "../../../modules/planning/public.ts";

export interface ReadModelTransaction {
  readonly opaque: unknown;
}

export interface PeopleDirectoryActor {
  readonly memberId: string;
  readonly role: "admin" | "member" | "owner";
  readonly userId: string;
  readonly workspaceId: string;
}

export type PeopleDirectoryLifecycle = "active" | "archived";
/**
 * The directory's orders. GAP-053 (`PEOPLE-010`) adds `last-contacted`, the
 * newest call, conversation, or activity first with never-contacted people
 * last, and `recently-updated`, the person record changed most recently first.
 */
export type PeopleDirectorySort =
  | "family-name"
  | "given-name"
  | "last-contacted"
  | "recently-added"
  | "recently-updated";

const SORTS: ReadonlySet<string> = new Set<PeopleDirectorySort>([
  "family-name",
  "given-name",
  "last-contacted",
  "recently-added",
  "recently-updated",
]);

export const PEOPLE_DIRECTORY_TAG_PREVIEW_LIMIT = 5;
/** How far ahead a date or a reminder still counts as coming up. */
export const PEOPLE_DIRECTORY_COMING_UP_DAYS = 90;

export interface PeopleDirectoryTag {
  readonly id: string;
  readonly name: string;
}

/** The active stay-in-touch cadence a person is kept up with. */
export interface PeopleDirectoryCadence {
  readonly intervalCount: number;
  readonly intervalUnit: CadenceUnit;
  readonly nextDueAt: string;
}

/**
 * The one nearest thing ahead for a person: an open task by its due date,
 * overdue ones included, or the next occurrence, within
 * `PEOPLE_DIRECTORY_COMING_UP_DAYS`, of an important date or of a reminder of
 * its own. The earliest calendar day in the member's time zone wins; on one
 * day a task comes before a date, and a date before a reminder.
 */
export type PeopleDirectoryComingUp =
  | { readonly dueAt: string; readonly kind: "task"; readonly title: string }
  | {
    /** The stored kind, such as `birthday`. */
    readonly dateKind: string;
    readonly kind: "important-date";
    readonly occursOn: string;
    readonly title: string;
    /** How many years the day marks, when the year is known and exact. */
    readonly years?: number;
  }
  | {
    readonly kind: "reminder";
    readonly occursOn: string;
    readonly title: string;
  };

/**
 * What a row says of a person beyond who they are. It is read only for the
 * page being answered, and never for a directory-only reader.
 */
export interface PeopleDirectoryDetails {
  readonly cadence?: PeopleDirectoryCadence;
  readonly comingUp?: PeopleDirectoryComingUp;
  readonly description?: string;
  /** Their newest call, conversation, or activity. */
  readonly lastContactAt?: string;
  /** Their current occupation, the newest when they hold several. */
  readonly occupation?: {
    readonly organizationName?: string;
    readonly title: string;
  };
}

export interface PeopleDirectoryPerson extends PeopleDirectoryDetails {
  /** The stored colour, and the image file only while it can be drawn. */
  readonly avatar?: PersonAvatarRecord;
  readonly familyName?: string;
  readonly givenName: string;
  readonly id: string;
  readonly isPartial: boolean;
  readonly isStarred: boolean;
  readonly lifecycle: PeopleDirectoryLifecycle;
  readonly middleName?: string;
  readonly nickname?: string;
  readonly tagCount: number;
  readonly tags: readonly PeopleDirectoryTag[];
}

/**
 * One `replace(text, from, to)` of the name fold, applied in order to the
 * lowercased name (`SEARCH-001`). The transport supplies the steps; the
 * repository only repeats them, so the rules have one home.
 */
export type PeopleDirectoryNameFoldStep = readonly [from: string, to: string];

export interface ListPeopleInput {
  readonly cursor?: string;
  /**
   * Answers who the people are and no field about anything else, for a personal
   * token: its `people:read` grant covers no profile fact, date, interaction,
   * or plan. The route refuses such a reader `reachOut`, but the
   * `last-contacted` order and its cursor stay what they are for everybody.
   */
  readonly directoryOnly?: boolean;
  readonly excludePersonId?: string;
  readonly lifecycle?: PeopleDirectoryLifecycle;
  readonly limit?: number;
  /** How names are folded before `nameForms` is matched. */
  readonly nameFold?: readonly PeopleDirectoryNameFoldStep[];
  /**
   * The search's folded spellings across scripts and keyboard layouts that a
   * name may contain, beside the search as typed. They follow from `search`,
   * so a cursor need not carry them.
   */
  readonly nameForms?: readonly string[];
  /** Only active people due for contact before the member's day ends. */
  readonly reachOut?: boolean;
  readonly search?: string;
  readonly selectedPersonId?: string;
  readonly sort?: PeopleDirectorySort;
  /** Only starred people (GAP-053). */
  readonly starred?: boolean;
  /** Starred people before everybody else, each group in the sort. */
  readonly starredFirst?: boolean;
  readonly tagId?: string;
}

/**
 * Where a page ended: the last person's sort keys, their id, and whether
 * they are starred, which orders the page first when starred people lead.
 */
export interface PeopleDirectoryCursor {
  readonly id: string;
  readonly primary: string;
  readonly secondary: string;
  /** Whether that person is starred; a record that omits it is not. */
  readonly starred?: boolean;
}

export interface PeopleDirectoryPersonRecord extends PeopleDirectoryPerson {
  readonly cursor: PeopleDirectoryCursor;
}

export interface PeopleDirectoryCriteria {
  readonly excludePersonId?: string;
  readonly lifecycle: PeopleDirectoryLifecycle;
  readonly limit: number;
  readonly nameFold: readonly PeopleDirectoryNameFoldStep[];
  readonly nameForms: readonly string[];
  readonly reachOut: boolean;
  readonly search: string;
  readonly sort: PeopleDirectorySort;
  readonly starred: boolean;
  readonly starredFirst: boolean;
  readonly tagId?: string;
}

/** What the first page also counts; a page after a cursor repeats neither. */
export interface PeopleDirectoryCounts {
  /** Active people due for contact today, whatever the request's filters. */
  readonly reachOutCount?: number;
  /** Everybody the request's filters match. */
  readonly total?: number;
}

export type PeopleDirectoryRepositoryResult =
  | Failure<"forbidden">
  | { readonly status: "stale-cursor" }
  | PeopleDirectoryCounts & {
    readonly people: readonly PeopleDirectoryPersonRecord[];
    readonly status: "ready";
  };

export interface PeopleDirectoryRepository {
  findSelected?(
    command: PeopleDirectoryActor & {
      readonly lifecycle: PeopleDirectoryLifecycle;
      readonly personId: string;
    },
  ): Promise<PeopleDirectoryPersonRecord | undefined>;
  list(
    command: PeopleDirectoryActor & PeopleDirectoryCriteria & {
      readonly after?: PeopleDirectoryCursor;
      readonly directoryOnly: boolean;
      readonly now: Date;
    },
  ): Promise<PeopleDirectoryRepositoryResult>;
}

export type ListPeopleResult =
  | Failure<"forbidden">
  | { readonly status: "stale-cursor" }
  | PeopleDirectoryCounts & {
    readonly nextCursor?: string;
    readonly people: readonly PeopleDirectoryPerson[];
    readonly selected?: PeopleDirectoryPerson;
    readonly status: "ready";
  };

interface EncodedCursor extends Required<PeopleDirectoryCursor> {
  readonly excludePersonId: string | null;
  readonly lifecycle: PeopleDirectoryLifecycle;
  readonly reachOut: boolean;
  readonly search: string;
  readonly sort: PeopleDirectorySort;
  readonly starredOnly: boolean;
  readonly starredFirst: boolean;
  readonly tagId: string | null;
  /** Raised whenever a criterion is added; an older cursor is stale. */
  readonly version: 3;
}

function normalize(input: ListPeopleInput): PeopleDirectoryCriteria {
  const search = input.search?.trim().slice(0, 200) ?? "";
  const limit = Math.max(1, Math.min(50, Math.trunc(input.limit ?? 20)));
  return {
    ...(input.excludePersonId
      ? { excludePersonId: input.excludePersonId }
      : {}),
    lifecycle: input.lifecycle ?? "active",
    limit: Number.isFinite(limit) ? limit : 20,
    nameFold: search ? input.nameFold ?? [] : [],
    nameForms: search ? input.nameForms ?? [] : [],
    reachOut: input.reachOut ?? false,
    search,
    sort: input.sort ?? "given-name",
    starred: input.starred ?? false,
    starredFirst: input.starredFirst ?? false,
    ...(input.tagId ? { tagId: input.tagId } : {}),
  };
}

function base64UrlEncode(value: string): string {
  const binary = Array.from(
    new TextEncoder().encode(value),
    (byte) => String.fromCharCode(byte),
  ).join("");
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(
    /=+$/,
    "",
  );
}

function base64UrlDecode(value: string): string {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(
    normalized.length + (4 - normalized.length % 4) % 4,
    "=",
  );
  const bytes = Uint8Array.from(
    atob(padded),
    (character) => character.charCodeAt(0),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function decodeCursor(value: string): EncodedCursor | undefined {
  try {
    const parsed: unknown = JSON.parse(base64UrlDecode(value));
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const cursor = parsed as Partial<EncodedCursor>;
    if (
      cursor.version !== 3 ||
      (cursor.excludePersonId !== null &&
        !isUuid(cursor.excludePersonId ?? "")) ||
      !isUuid(cursor.id ?? "") ||
      typeof cursor.primary !== "string" ||
      typeof cursor.secondary !== "string" ||
      typeof cursor.reachOut !== "boolean" ||
      typeof cursor.starred !== "boolean" ||
      typeof cursor.starredOnly !== "boolean" ||
      typeof cursor.starredFirst !== "boolean" ||
      (cursor.lifecycle !== "active" && cursor.lifecycle !== "archived") ||
      typeof cursor.search !== "string" ||
      typeof cursor.sort !== "string" || !SORTS.has(cursor.sort) ||
      (cursor.tagId !== null && !isUuid(cursor.tagId ?? ""))
    ) {
      return undefined;
    }
    return cursor as EncodedCursor;
  } catch {
    return undefined;
  }
}

function cursorMatches(
  cursor: EncodedCursor,
  criteria: PeopleDirectoryCriteria,
): boolean {
  return cursor.lifecycle === criteria.lifecycle &&
    cursor.excludePersonId === (criteria.excludePersonId ?? null) &&
    cursor.reachOut === criteria.reachOut &&
    cursor.search === criteria.search && cursor.sort === criteria.sort &&
    cursor.starredOnly === criteria.starred &&
    cursor.starredFirst === criteria.starredFirst &&
    cursor.tagId === (criteria.tagId ?? null);
}

function encodeCursor(
  record: PeopleDirectoryPersonRecord,
  criteria: PeopleDirectoryCriteria,
): string {
  return base64UrlEncode(JSON.stringify(
    {
      ...record.cursor,
      starred: record.cursor.starred ?? false,
      excludePersonId: criteria.excludePersonId ?? null,
      lifecycle: criteria.lifecycle,
      reachOut: criteria.reachOut,
      search: criteria.search,
      sort: criteria.sort,
      starredFirst: criteria.starredFirst,
      starredOnly: criteria.starred,
      tagId: criteria.tagId ?? null,
      version: 3,
    } satisfies EncodedCursor,
  ));
}

function person(record: PeopleDirectoryPersonRecord): PeopleDirectoryPerson {
  return {
    ...(record.avatar ? { avatar: record.avatar } : {}),
    ...(record.cadence ? { cadence: record.cadence } : {}),
    ...(record.comingUp ? { comingUp: record.comingUp } : {}),
    ...(record.description ? { description: record.description } : {}),
    ...(record.familyName ? { familyName: record.familyName } : {}),
    givenName: record.givenName,
    id: record.id,
    isPartial: record.isPartial,
    isStarred: record.isStarred,
    ...(record.lastContactAt ? { lastContactAt: record.lastContactAt } : {}),
    lifecycle: record.lifecycle,
    ...(record.middleName ? { middleName: record.middleName } : {}),
    ...(record.nickname ? { nickname: record.nickname } : {}),
    ...(record.occupation ? { occupation: record.occupation } : {}),
    tagCount: record.tagCount,
    tags: record.tags.slice(0, PEOPLE_DIRECTORY_TAG_PREVIEW_LIMIT),
  };
}

/**
 * Read models carry no actor join of their own. The `workspaces` port answers
 * whether the actor may still read this workspace — without a lock, because
 * these paths take none — and the repository scopes by workspace alone.
 */
export function createPeopleDirectory(dependencies: {
  readonly actors: ActorRevalidation;
  /** Which day it is decides who is due and what comes up next. */
  readonly clock: Clock;
  readonly transaction: {
    run<T>(
      work: (transaction: ReadModelTransaction) => Promise<T>,
      scope?: TransactionScope,
    ): Promise<T>;
  };
  readonly repository: PeopleDirectoryRepository;
}) {
  const readable = async (actor: PeopleDirectoryActor): Promise<boolean> =>
    await actorMayRead(dependencies, actor);

  return {
    list: async (
      actor: PeopleDirectoryActor,
      input: ListPeopleInput,
    ): Promise<ListPeopleResult> => {
      if (!await readable(actor)) return { status: "forbidden" };
      const criteria = normalize(input);
      const decoded = input.cursor ? decodeCursor(input.cursor) : undefined;
      if (input.cursor && (!decoded || !cursorMatches(decoded, criteria))) {
        return { status: "stale-cursor" };
      }
      const result = await dependencies.repository.list({
        ...actor,
        ...criteria,
        directoryOnly: input.directoryOnly ?? false,
        now: dependencies.clock.now(),
        ...(decoded
          ? {
            after: {
              id: decoded.id,
              primary: decoded.primary,
              secondary: decoded.secondary,
              starred: decoded.starred,
            },
          }
          : {}),
      });
      if (result.status !== "ready") return result;
      const selected = input.selectedPersonId &&
          input.selectedPersonId !== input.excludePersonId &&
          dependencies.repository.findSelected
        ? await dependencies.repository.findSelected({
          ...actor,
          lifecycle: criteria.lifecycle,
          personId: input.selectedPersonId,
        })
        : undefined;
      const hasMore = result.people.length > criteria.limit;
      const page = result.people.slice(0, criteria.limit);
      const final = page.at(-1);
      return {
        ...(hasMore && final
          ? { nextCursor: encodeCursor(final, criteria) }
          : {}),
        people: page.map(person),
        ...(result.reachOutCount === undefined
          ? {}
          : { reachOutCount: result.reachOutCount }),
        ...(selected ? { selected: person(selected) } : {}),
        status: "ready",
        ...(result.total === undefined ? {} : { total: result.total }),
      };
    },
  };
}

export type PeopleDirectory = ReturnType<typeof createPeopleDirectory>;
