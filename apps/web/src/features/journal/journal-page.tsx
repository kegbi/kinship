/**
 * The Journal (JOURNAL-001): a field to write in, then every day there is
 * something to say about, newest first; and the page of one entry, which a
 * search or a kept link opens.
 */

import { useCallback, useState } from "react";
import {
  getJournalItem,
  type JournalTimelineItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { LoadMore, mountIsland, useApi } from "../../islands/core/index.ts";
import { backIcon } from "../../lib/icons.ts";
import { loadMember, type Member, todayOf } from "../../lib/member.ts";
import { Day } from "./journal-day.tsx";
import { journalDays } from "./journal.ts";
import { JournalWriting } from "./journal-writing.tsx";
import { useJournal } from "./use-journal.ts";

export const JOURNAL_ISLAND = "journal-surface";
const LIST_ID = "journal-days";

export function JournalPage({ member }: { readonly member: Member }) {
  const journal = useJournal(member);
  const { cursor, days, is } = journal;
  return (
    <>
      <header className="page-head">
        <h1>Journal</h1>
      </header>
      <JournalWriting journal={journal} />
      <ol className="journal-days" id={LIST_ID}>
        {days.map((day) => <Day day={day} journal={journal} key={day.day} />)}
      </ol>
      {is === "loading" ? <Loading lines={days.length > 0 ? 2 : 6} /> : null}
      {is === "failed"
        ? (
          <Failed onRetry={journal.retry}>
            {cursor
              ? "The entries before these didn’t load."
              : "Your journal didn’t load."}
          </Failed>
        )
        : null}
      {is === "ready" && days.length === 0
        ? (
          <p className="quiet">
            Nothing yet. What you write, and how your days were, stays here.
          </p>
        )
        : null}
      <LoadMore
        controls={LIST_ID}
        cursor={is === "ready" ? cursor : undefined}
        label="Show earlier"
        list="journal"
        onLoad={journal.read}
      />
    </>
  );
}

export function JournalItemPage(
  { itemId, member, onLeave }: {
    readonly itemId: string;
    readonly member: Member;
    /** Goes back to the journal, once the entry is deleted. */
    readonly onLeave: () => void;
  },
) {
  const { workspaceId } = member;
  const read = useApi(
    useCallback(() => getJournalItem(itemId, workspaceId), [
      itemId,
      workspaceId,
    ]),
  );
  const [saved, setSaved] = useState<JournalTimelineItem | undefined>();
  const item = saved ?? read.data?.item;
  const days = item ? journalDays([item], member.effectiveTimezone) : [];
  const gone = read.problem?.status === 404 || read.problem?.status === 400;
  return (
    <>
      <a className="crumb" href="/app/journal">
        <Icon path={backIcon} />Journal
      </a>
      {item
        ? (
          <ol className="journal-days">
            <Day
              alone
              day={days[0]!}
              journal={{
                apply: ({ gone = [], items = [] }) => {
                  if (gone.includes(itemId)) onLeave();
                  setSaved(items.find(({ id }) => id === itemId) ?? item);
                },
                days,
                member,
                // Only the entry was read, not what else the day has.
                ratingKnown: () => false,
                refresh: () => {
                  setSaved(undefined);
                  read.reload();
                },
                today: todayOf(member),
              }}
            />
          </ol>
        )
        : (
          <>
            <h1 className={gone ? undefined : "sr-only"}>
              {gone ? "This entry isn’t here any more" : "Journal entry"}
            </h1>
            {gone
              ? null
              : read.status === "loading"
              ? <Loading lines={4} />
              : <Failed onRetry={read.reload}>This entry didn’t load.</Failed>}
          </>
        )}
    </>
  );
}

/**
 * Puts the journal, or the one entry its address names, into the frame the
 * page drew. Without a session the shell shows its own message instead.
 */
export async function mountJournal(): Promise<() => void> {
  const root = document.querySelector<HTMLElement>("[data-journal]");
  const member = root ? await loadMember() : undefined;
  if (!root || !member) return () => undefined;
  const itemId = root.dataset.journal === "entry" &&
    location.pathname.split("/").filter(Boolean).at(-1);
  return mountIsland(
    root,
    JOURNAL_ISLAND,
    itemId
      ? (
        <JournalItemPage
          itemId={itemId}
          member={member}
          onLeave={() => location.assign("/app/journal")}
        />
      )
      : <JournalPage member={member} />,
  );
}
