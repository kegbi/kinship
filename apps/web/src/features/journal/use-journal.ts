/**
 * The journal's list and what is done to it. It is read page by page; what is
 * saved or deleted here is put into the days already read, so the reader stays
 * where they are.
 */

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  type JournalLinkableActivity,
  type JournalTimelineItem,
  listJournal,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { useLatestRequest } from "../../islands/core/index.ts";
import { type Member, todayOf } from "../../lib/member.ts";
import {
  type JournalDay,
  journalDays,
  ratingIsKnown,
  withItems,
} from "./journal.ts";
import type { EntrySaved } from "./save-entry.ts";

/** What a day, wherever it is shown, needs of the page around it. */
export interface JournalView {
  /** Shows what was saved and takes away what went. */
  readonly apply: (saved: Partial<EntrySaved>) => void;
  readonly days: readonly JournalDay[];
  readonly member: Member;
  /** Whether it is known how that day was, or that nobody said. */
  readonly ratingKnown: (day: string) => boolean;
  /** Reads again, when something may be half saved. */
  readonly refresh: () => void;
  readonly today: string;
}

export interface Journal extends JournalView {
  readonly cursor: string | undefined;
  readonly is: "failed" | "loading" | "ready";
  /** What was logged as a contact and is not in the journal yet. */
  readonly linkable: readonly JournalLinkableActivity[];
  readonly read: (cursor?: string) => Promise<void>;
  /** Reads what failed to load once more. */
  readonly retry: () => void;
}

interface Read {
  readonly cursor?: string | undefined;
  readonly is: Journal["is"];
  readonly items: readonly JournalTimelineItem[];
  readonly linkable: readonly JournalLinkableActivity[];
  readonly reached?: string | undefined;
}

/** Later than any item, so no day counts as read before the first answer. */
const NOTHING_READ = "9999-12-31T00:00Z";

export function useJournal(member: Member): Journal {
  const [state, setState] = useState<Read>({
    is: "loading",
    items: [],
    linkable: [],
    reached: NOTHING_READ,
  });
  const request = useLatestRequest();
  const read = (cursor?: string) =>
    request(() => listJournal(member.workspaceId, cursor ? { cursor } : {}))
      .then((answer) => {
        if (!answer) return;
        const page = answer.data;
        setState((current) =>
          page
            ? {
              cursor: page.nextCursor,
              is: "ready",
              items: withItems(cursor ? current.items : [], page.items),
              linkable: page.activities,
              reached: page.nextCursor && page.items.at(-1)?.occurredAt,
            }
            : { ...current, cursor, is: "failed" }
        );
      });
  const start = useEffectEvent(() => void read());
  useEffect(() => start(), []);
  const { items } = state;
  const days = useMemo(
    () => journalDays(items, member.effectiveTimezone),
    [items, member],
  );
  return {
    apply: ({ gone = [], items: saved = [] }) =>
      setState((current) => {
        const linked = saved.flatMap((item) =>
          item.type === "activity" ? [item.activity.id] : []
        );
        return {
          ...current,
          items: withItems(
            current.items.filter(({ id }) => !gone.includes(id)),
            saved,
          ),
          linkable: current.linkable.filter(({ id }) => !linked.includes(id)),
        };
      }),
    cursor: state.cursor,
    days,
    is: state.is,
    linkable: state.linkable,
    member,
    ratingKnown: (day) => ratingIsKnown(day, state.reached),
    read,
    refresh: () => void read(),
    retry: () => {
      setState((current) => ({ ...current, is: "loading" }));
      void read(state.cursor);
    },
    today: todayOf(member),
  };
}
