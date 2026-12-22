/**
 * Today: what the day holds, whose turn it is to hear from the member, and
 * the way back to what was written down last.
 *
 * Each part has its own read, so one that fails says so in its place while
 * the others stand. A part is drawn once everything above it has its answer:
 * nothing that can already be read moves again. In a workspace with nobody in
 * it, the page asks for the first names instead.
 */

import { useEffect, useEffectEvent, useState } from "react";
import {
  getTodayAttention,
  getTodayFavoriteNotes,
  getTodayRecentActivity,
  getTodayRecentPeople,
  listPeople,
  recordPersonView,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { skeletonVariants } from "@/components/ui/variants.ts";
import {
  type ApiCall,
  mountIsland,
  settle,
  type Settled,
  useLatestRequest,
  useWindowEvents,
} from "../../islands/core/index.ts";
import { loadMember, type Member, todayOf } from "../../lib/member.ts";
import { longDay } from "../../lib/when.ts";
import {
  CONTACT_CHANGED_EVENT,
  REMINDER_CHANGED_EVENT,
  TASK_CHANGED_EVENT,
} from "../add/events.ts";
import { FirstRun } from "../first-run/first-run.tsx";
import { type Agenda, agendaOf, daySentence } from "./agenda.ts";
import { AgendaList } from "./agenda-list.tsx";
import { Lately } from "./lately.tsx";
import { PinnedNotes, ReachOutList, RecentFaces } from "./people-beside.tsx";

export const TODAY_PAGE_ISLAND = "today-page";

interface Part<T> {
  readonly is: "failed" | "loading" | "ready";
  readonly read: () => Promise<void>;
  readonly value?: T;
}

/** One part's read; asked again, it keeps what it shows until the answer. */
function usePart<T>(call: ApiCall<T>): Part<T> {
  const [part, setPart] = useState<Pick<Part<T>, "is" | "value">>({
    is: "loading",
  });
  const request = useLatestRequest();
  const show = (answer: Settled<T> | undefined) => {
    if (!answer) return;
    setPart((shown) =>
      answer.data === undefined
        ? shown.is === "ready" ? shown : { is: "failed" }
        : { is: "ready", value: answer.data }
    );
  };
  const start = useEffectEvent(() => void request(call).then(show));
  useEffect(() => start(), []);
  return {
    ...part,
    read: () => {
      setPart((shown) => shown.is === "failed" ? { is: "loading" } : shown);
      return request(call).then(show);
    },
  };
}

export function TodayPage({ member }: { readonly member: Member }) {
  const { workspaceId } = member;
  const attention = usePart(() => getTodayAttention(workspaceId));
  const recent = usePart(() => getTodayRecentPeople(workspaceId));
  const pinned = usePart(() => getTodayFavoriteNotes(workspaceId));
  const lately = usePart(() => getTodayRecentActivity(workspaceId));
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());

  const today = attention.value?.date ?? todayOf(member);
  const agenda = attention.value && agendaOf(attention.value, member);

  useWindowEvents(
    [TASK_CHANGED_EVENT, REMINDER_CHANGED_EVENT],
    () => void attention.read(),
  );
  useWindowEvents([CONTACT_CHANGED_EVENT], () => {
    void attention.read();
    void pinned.read();
    void lately.read();
  });
  const readAll = () =>
    Promise.all([attention, recent, pinned, lately].map(({ read }) => read()));
  const wake = useEffectEvent(() => {
    // A page left open overnight must not go on saying yesterday.
    if (!document.hidden && todayOf(member) !== today) void readAll();
  });
  useEffect(() => {
    const listener = () => wake();
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  }, []);

  const [started, setStarted] = useState(false);
  const empty = !started && agenda && nothingIn(agenda) &&
    recent.value?.people.length === 0;
  const people = usePeopleCount(empty ? workspaceId : undefined);
  /** The first ones are here: they are whom the page begins with. */
  const begin = async (personIds: readonly string[]): Promise<void> => {
    for (const id of personIds) {
      await settle(() => recordPersonView(id, workspaceId));
    }
    await readAll();
    setStarted(true);
    document.getElementById("main-content")?.focus();
  };
  if (empty && people === 0) {
    return (
      <FirstRun
        member={member}
        onAdded={(personIds) => void begin(personIds)}
      />
    );
  }
  const asking = empty && people === undefined;

  /** The part, once it and all above it have their answers. */
  const drawn = <T,>(part: Part<T>, ...above: readonly Part<unknown>[]) =>
    !asking && [part, ...above].every(({ is }) => is !== "loading");
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{longDay(today, member.locale)}</h1>
          <p>
            {agenda && !asking
              ? daySentence(agenda, today, done)
              : attention.is === "failed"
              ? null
              : (
                <span
                  className={skeletonVariants({
                    className: "today-saying",
                    shape: "line-60",
                  })}
                />
              )}
          </p>
        </div>
      </header>
      <div className="today">
        <section aria-labelledby="today-agenda" className="section">
          <h2 className="sr-only" id="today-agenda">Agenda</h2>
          {!drawn(attention) ? <Loading lines={7} /> : agenda
            ? (
              <AgendaList
                agenda={agenda}
                done={done}
                member={member}
                onDismissed={() => {
                  document.getElementById("main-content")?.focus();
                  void attention.read();
                }}
                onTask={(task) => {
                  const next = new Set(done);
                  if (task.status === "completed") next.add(task.id);
                  else next.delete(task.id);
                  setDone(next);
                }}
                today={today}
              />
            )
            : (
              <Failed onRetry={() => void attention.read()}>
                What is due didn’t load.
              </Failed>
            )}
        </section>
        <aside aria-label="People and notes">
          {drawn(attention)
            ? agenda && (
              <ReachOutList agenda={agenda} member={member} today={today} />
            )
            : <Loading lines={4} />}
          {drawn(recent, attention)
            ? recent.value
              ? <RecentFaces people={recent.value.people} />
              : (
                <Failed onRetry={() => void recent.read()}>
                  Whom you opened last didn’t load.
                </Failed>
              )
            : null}
          {drawn(pinned, attention, recent)
            ? pinned.value
              ? <PinnedNotes notes={pinned.value.items} />
              : (
                <Failed onRetry={() => void pinned.read()}>
                  Your pinned notes didn’t load.
                </Failed>
              )
            : null}
        </aside>
        {drawn(lately, attention, recent, pinned)
          ? lately.value
            ? (
              <Lately
                items={lately.value.items}
                member={member}
                today={today}
              />
            )
            : (
              <div className="today-lately">
                <Failed onRetry={() => void lately.read()}>
                  What happened lately didn’t load.
                </Failed>
              </div>
            )
          : null}
      </div>
    </>
  );
}

const nothingIn = (agenda: Agenda) =>
  agenda.late.length + agenda.days.length + agenda.later.length +
      agenda.reachOut.length + agenda.next.length === 0;

/** How many people the workspace has, asked only where it may be none. */
function usePeopleCount(workspaceId: string | undefined): number | undefined {
  const [count, setCount] = useState<number | undefined>();
  const request = useLatestRequest();
  useEffect(() => {
    if (!workspaceId) return;
    void request(() => listPeople({ limit: 1 }, workspaceId)).then((answer) => {
      // Unanswered, the page is drawn as it is, with nothing planned.
      if (answer) setCount(answer.data?.total ?? 1);
    });
  }, [request, workspaceId]);
  return workspaceId ? count : undefined;
}

/** Puts Today into the frame its static page holds. */
export async function mountToday(): Promise<() => void> {
  const root = document.querySelector<HTMLElement>("[data-today]");
  const member = root ? await loadMember() : undefined;
  if (!root || !member) return () => undefined;
  return mountIsland(root, TODAY_PAGE_ISLAND, <TodayPage member={member} />);
}
