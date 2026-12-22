/**
 * Reading the list of people: a page at a time, again when something about
 * them changed, and from the start when a filter did. What is shown stays
 * until the next answer is here, so the page never blinks, and the address
 * always says what is shown.
 */

import { useEffect, useEffectEvent, useState } from "react";
import {
  type ApiResult,
  listPeople,
  type PeopleDirectoryInput,
  type PeopleDirectoryLifecycle,
  type PeopleDirectoryPage,
  type PeopleDirectoryPerson,
  type PeopleDirectorySort,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { useLatestRequest } from "../../../islands/core/index.ts";
import { addressOf, inputOf, type ListQuery, queryOf } from "./people-list.ts";

/** One answer: some of the people, and how many there are. */
export interface Shown {
  readonly cursor?: string | undefined;
  readonly people: readonly PeopleDirectoryPerson[];
  /** The filters it is the answer to. */
  readonly query: ListQuery;
  /** How many wait to hear from the member, whatever the filters. */
  readonly reachOutCount: number;
  readonly total: number;
}

export interface PeopleSource {
  readonly lifecycle: PeopleDirectoryLifecycle;
  /** The order the member's lists have. */
  readonly usual: PeopleDirectorySort;
  readonly workspaceId: string;
}

export interface People {
  /** The first answer, or that of a new filter, did not arrive. */
  readonly failed: boolean;
  /** An answer to what was just asked for is on its way. */
  readonly loading: boolean;
  /** The next people did not arrive; asking for them again may help. */
  readonly moreFailed: boolean;
  readonly more: () => Promise<void>;
  /** What is shown could not be read again, so it may not be so any more. */
  readonly outdated: boolean;
  readonly query: ListQuery;
  /** Shows what `query` asks for, or the same people as they are now. */
  readonly read: (query?: ListQuery) => Promise<void>;
  readonly shown: Shown | undefined;
}

/** The first pages, until there are at least `count` people or no more. */
async function readFrom(
  input: PeopleDirectoryInput,
  count: number,
  { signal, workspaceId }: {
    readonly signal: AbortSignal;
    readonly workspaceId: string;
  },
): Promise<ApiResult<PeopleDirectoryPage>> {
  const first = await listPeople(input, workspaceId);
  let last = first;
  const people = first.ok ? [...first.value.people] : [];
  while (
    last.ok && last.value.nextCursor && people.length < count && !signal.aborted
  ) {
    last = await listPeople(
      { ...input, cursor: last.value.nextCursor },
      workspaceId,
    );
    if (last.ok) people.push(...last.value.people);
  }
  if (!first.ok || !last.ok) return last;
  const { nextCursor: _first, ...page } = first.value;
  const { nextCursor } = last.value;
  return {
    ok: true,
    value: { ...page, people, ...(nextCursor ? { nextCursor } : {}) },
  };
}

export function usePeople(
  { lifecycle, usual, workspaceId }: PeopleSource,
): People {
  const [query, setQuery] = useState(() =>
    queryOf(globalThis.location.search, usual)
  );
  const [shown, setShown] = useState<Shown | undefined>();
  const [outdated, setOutdated] = useState(false);
  const [is, setIs] = useState<"failed" | "loading" | "more-failed" | "ready">(
    "loading",
  );
  const request = useLatestRequest();

  /** Asks for at least `count` people, and says so in the address. */
  const ask = (next: ListQuery, count: number) => {
    const { hash, pathname } = globalThis.location;
    globalThis.history.replaceState(
      globalThis.history.state,
      "",
      addressOf(pathname, next, usual) + hash,
    );
    return request((signal) =>
      readFrom(inputOf(lifecycle, next), count, { signal, workspaceId })
    );
  };
  const show = (
    next: ListQuery,
    answer: Awaited<ReturnType<typeof ask>>,
  ): void => {
    if (!answer) return;
    // People that are shown already stay when they could not be read again.
    if (!answer.data) {
      const again = next === shown?.query;
      setOutdated(again);
      return setIs(again ? "ready" : "failed");
    }
    const { nextCursor, people, reachOutCount = 0, total } = answer.data;
    setShown({
      cursor: nextCursor,
      people,
      query: next,
      reachOutCount,
      total: total ?? people.length,
    });
    setOutdated(false);
    setIs("ready");
  };
  const readAtLeast = async (next: ListQuery, count: number) => {
    setQuery(next);
    if (next !== shown?.query) setIs("loading");
    show(next, await ask(next, count));
  };
  const start = useEffectEvent(() =>
    void ask(query, 1).then((answer) => show(query, answer))
  );
  useEffect(() => start(), []);

  const more = async () => {
    if (!shown?.cursor) return;
    const { cursor, people } = shown;
    const answer = await request(() =>
      listPeople({ ...inputOf(lifecycle, shown.query), cursor }, workspaceId)
    );
    if (!answer) return;
    if (answer.data) {
      const known = new Set(people.map(({ id }) => id));
      const fresh = answer.data.people.filter(({ id }) => !known.has(id));
      setShown({
        ...shown,
        cursor: answer.data.nextCursor,
        people: [...people, ...fresh],
      });
      setIs("ready");
    } else if (answer.problem?.status === 409) {
      // The person the next page follows has moved, so the list is read anew.
      await readAtLeast(shown.query, people.length + 1);
    } else setIs("more-failed");
  };

  return {
    failed: is === "failed",
    loading: is === "loading",
    more,
    moreFailed: is === "more-failed",
    outdated,
    query,
    read: (next = query) =>
      readAtLeast(next, next === shown?.query ? shown.people.length : 1),
    shown,
  };
}
