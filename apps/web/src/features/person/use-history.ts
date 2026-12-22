/**
 * The history as far as the member has opened it. It is read beside the
 * person, not after, and read again to the same depth when something in it
 * changed.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  listPersonTimeline,
  type PersonTimelineItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { useLatestRequest } from "../../islands/core/index.ts";
import type { HistoryFilter } from "./history.ts";

/** The page opens on what is recent; asking for more brings more at once. */
const FIRST = 8;
const MORE = 20;
/** The most the API answers at once. */
const LIMIT = 50;

export interface History {
  readonly cursor: string | undefined;
  readonly filter: HistoryFilter;
  readonly is: "failed" | "loading" | "ready";
  readonly items: readonly PersonTimelineItem[];
  readonly choose: (filter: HistoryFilter) => void;
  readonly more: (cursor: string) => Promise<void>;
  readonly refresh: () => Promise<void>;
}

interface Read {
  readonly cursor?: string | undefined;
  readonly is: History["is"];
  readonly items: readonly PersonTimelineItem[];
}

export function useHistory(
  personId: string,
  workspaceId: string,
  first: HistoryFilter,
): History {
  const [filter, setFilter] = useState(first);
  const [read, setRead] = useState<Read>({ is: "loading", items: [] });
  const request = useLatestRequest();
  const shown = useRef(0);
  useEffect(() => {
    shown.current = read.items.length;
  }, [read.items.length]);

  const page = useCallback(
    (limit: number, cursor?: string) =>
      request(() =>
        listPersonTimeline(personId, {
          ...(cursor ? { cursor } : {}),
          ...(filter === "all" ? {} : { kind: filter }),
          limit,
        }, workspaceId)
      ),
    [filter, personId, request, workspaceId],
  );

  /** From the newest down to `depth` entries; nothing when asked again. */
  const load = useCallback(async (
    depth: number,
  ): Promise<Partial<Read> | undefined> => {
    const items: PersonTimelineItem[] = [];
    let cursor: string | undefined;
    do {
      const answer = await page(
        Math.min(LIMIT, Math.max(FIRST, depth - items.length)),
        cursor,
      );
      if (!answer) return undefined;
      if (!answer.data) return { is: "failed" };
      items.push(...answer.data.items);
      cursor = answer.data.nextCursor;
    } while (cursor && items.length < depth);
    return { cursor, is: "ready", items };
  }, [page]);
  const show = useCallback((next: Partial<Read> | undefined) => {
    if (next) setRead((current) => ({ ...current, ...next }));
  }, []);
  useEffect(() => {
    void load(FIRST).then(show);
  }, [load, show]);

  return {
    choose: (next) => {
      if (next === filter) return;
      setRead({ is: "loading", items: [] });
      setFilter(next);
    },
    cursor: read.cursor,
    filter,
    is: read.is,
    items: read.items,
    more: async (cursor) => {
      const answer = await page(MORE, cursor);
      if (!answer) return;
      if (!answer.data) {
        // Something it was counting from changed: start over, as deep.
        return load(shown.current + MORE).then(show);
      }
      const { items, nextCursor } = answer.data;
      setRead((current) => ({
        cursor: nextCursor,
        is: "ready",
        items: [...current.items, ...items],
      }));
    },
    refresh: () => load(shown.current + 1).then(show),
  };
}
