/**
 * Everybody the member knows, or everybody they archived: found by name,
 * narrowed by a few chips, in the order they like. The next people come as
 * the end of the list comes near. Choosing several puts the acts for them in
 * the place of the filters.
 */

import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type {
  PeopleDirectoryLifecycle,
  PeopleDirectorySort,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import {
  LoadMore,
  mountIsland,
  useDocumentEvent,
  useWindowEvents,
} from "../../../islands/core/index.ts";
import { useOnDemand } from "../../../islands/core/on-demand.ts";
import { backIcon } from "../../../lib/icons.ts";
import { whenIdle, whenInView } from "../../../lib/idle.ts";
import { type Member, memberOf, todayOf } from "../../../lib/member.ts";
import { addPersonPath } from "../../../lib/person-name.ts";
import { resolveWorkspaceSession } from "../../../lib/workspace-context.ts";
import {
  CONTACT_CHANGED_EVENT,
  REMINDER_CHANGED_EVENT,
  TASK_CHANGED_EVENT,
} from "../../add/events.ts";
import { PeopleBar } from "./people-bar.tsx";
import type { Act } from "./people-choosing.tsx";
import {
  choose,
  countWords,
  isNarrowed,
  leave,
  type ListQuery,
  PEOPLE_CHANGED_EVENT,
  type Selection,
} from "./people-list.ts";
import { PeopleTable } from "./people-table.tsx";
import { type People, usePeople } from "./use-people.ts";

export const PEOPLE_PAGE_ISLAND = "people-page";

const LIST_ID = "people-list";

const loadChoosing = async () =>
  (await import("./people-choosing.tsx")).PeopleChoosing;

const PeopleDuplicates = lazy(async () => ({
  default: (await import("../duplicates/people-duplicates.tsx"))
    .PeopleDuplicates,
}));

export interface PeoplePageProps {
  readonly lifecycle: PeopleDirectoryLifecycle;
  readonly member: Member;
  /** The order the member's lists have. */
  readonly usual: PeopleDirectorySort;
}

export function PeoplePage({ lifecycle, member, usual }: PeoplePageProps) {
  const { workspaceId } = member;
  const list = usePeople({ lifecycle, usual, workspaceId });
  const { loading, query, read, shown } = list;
  const [selection, setSelection] = useState<Selection | undefined>();
  const [running, setRunning] = useState<Act | undefined>();
  const [PeopleChoosing, askForActs] = useOnDemand(loadChoosing);
  const opener = useRef<HTMLButtonElement>(null);
  const archived = lifecycle === "archived";
  const title = archived ? "Archived people" : "People";
  const nobodyAtAll = shown?.total === 0 && !isNarrowed(query);

  useWindowEvents([
    CONTACT_CHANGED_EVENT,
    PEOPLE_CHANGED_EVENT,
    REMINDER_CHANGED_EVENT,
    TASK_CHANGED_EVENT,
  ], () => void read());

  const stop = () => {
    flushSync(() => setSelection(undefined));
    (opener.current ?? document.getElementById("main-content"))?.focus();
  };
  useDocumentEvent<KeyboardEvent>("keydown", ({ key, target }) => {
    // A menu or a dialog over the page keeps its own Escape.
    const over = target instanceof Element && target.closest(".dialog, .menu");
    if (selection && !running && key === "Escape" && !over) stop();
  });
  return (
    <>
      <header className="page-head people-head">
        <div>
          {archived
            ? (
              <a className="crumb" href="/app/people">
                <Icon path={backIcon} />
                People
              </a>
            )
            : null}
          <h1>
            {title}
            {shown?.total && !loading
              ? <span className="faint">{` ${shown.total}`}</span>
              : null}
          </h1>
        </div>
        {archived ? null : <Twice />}
        {selection ? null : (
          <div className="page-actions">
            {shown && shown.people.length > 0
              ? (
                <Button
                  onClick={() => {
                    askForActs();
                    setSelection(new Map());
                  }}
                  ref={opener}
                  variant="outline"
                >
                  Select
                </Button>
              )
              : null}
            {archived ? null : (
              <a
                className={buttonVariants({ className: "people-add" })}
                href="/app/people/new"
              >
                Add person
              </a>
            )}
          </div>
        )}
      </header>
      {selection && PeopleChoosing
        ? (
          <PeopleChoosing
            lifecycle={lifecycle}
            member={member}
            onDone={stop}
            onRunning={setRunning}
            onSelection={setSelection}
            people={shown?.people ?? []}
            running={running}
            selection={selection}
          />
        )
        : nobodyAtAll
        ? null
        : (
          <PeopleBar
            lifecycle={lifecycle}
            onQuery={(next) => void read(next)}
            query={query}
            reachOutCount={shown?.reachOutCount ?? 0}
            workspaceId={workspaceId}
          />
        )}
      <p className="sr-only" role="status">
        {shown && !loading ? countWords(shown.total) : ""}
      </p>
      <Listed
        fixed={running !== undefined}
        lifecycle={lifecycle}
        list={list}
        member={member}
        onSelection={setSelection}
        selection={selection}
        title={title}
      />
      {archived || !shown ? null : (
        <p className="people-end">
          <a className="quiet" href="/app/people/archived">Archived people</a>
        </p>
      )}
    </>
  );
}

/** Whoever may be in here twice, looked for once the page has settled. */
function Twice() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let live = true;
    whenIdle(() => {
      if (live) setIdle(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return idle
    ? (
      <Suspense fallback={null}>
        <div className="people-twice">
          <PeopleDuplicates />
        </div>
      </Suspense>
    )
    : null;
}

function Listed(
  { fixed, lifecycle, list, member, onSelection, selection, title }: {
    readonly fixed: boolean;
    readonly lifecycle: PeopleDirectoryLifecycle;
    readonly list: People;
    readonly member: Member;
    readonly onSelection: (selection: Selection) => void;
    readonly selection: Selection | undefined;
    readonly title: string;
  },
) {
  const { failed, loading, more, moreFailed, outdated, query, read, shown } =
    list;
  if (failed) {
    return (
      <Failed onRetry={() => void read({ ...query })}>
        The list didn’t load.
      </Failed>
    );
  }
  if (!shown) return <Loading lines={9} />;
  const { cursor, people } = shown;
  if (people.length === 0) {
    return (
      <Nobody
        lifecycle={lifecycle}
        onQuery={(next) => void read(next)}
        query={shown.query}
      />
    );
  }
  return (
    <>
      {outdated
        ? (
          <Failed onRetry={() => void read()}>
            The list could not be read again, so it may be out of date.
          </Failed>
        )
        : null}
      <PeopleTable
        busy={loading}
        fixed={fixed}
        id={LIST_ID}
        label={title}
        member={member}
        onChoose={(person, chosen) => {
          const before = selection ?? new Map();
          onSelection(
            chosen
              ? choose(before, [person], member.nameOrder).selection
              : leave(before, [person]),
          );
        }}
        people={people}
        selection={selection}
        sort={shown.query.sort}
        today={todayOf(member)}
      />
      {moreFailed
        ? (
          <Failed onRetry={() => void more()}>
            The next ones didn’t load.
          </Failed>
        )
        : null}
      <Next cursor={moreFailed ? undefined : cursor} onNear={more}>
        <LoadMore
          controls={LIST_ID}
          cursor={moreFailed ? undefined : cursor}
          label="Show more people"
          list="people"
          onLoad={more}
        />
      </Next>
    </>
  );
}

/** Asks for the next people as the end of the list comes near. */
function Next(
  { children, cursor, onNear }: {
    readonly children: ReactNode;
    readonly cursor: string | undefined;
    readonly onNear: () => Promise<void>;
  },
) {
  const end = useRef<HTMLDivElement>(null);
  const near = useEffectEvent(() => void onNear());
  useEffect(
    () =>
      cursor && end.current ? whenInView(end.current, () => near()) : undefined,
    [cursor],
  );
  return <div className="people-more" ref={end}>{children}</div>;
}

function Nobody(
  { lifecycle, onQuery, query }: {
    readonly lifecycle: PeopleDirectoryLifecycle;
    readonly onQuery: (query: ListQuery) => void;
    readonly query: ListQuery;
  },
) {
  const { reachOut, search, starred, tagId } = query;
  const everybody = { ...query, reachOut: false, starred: false, tagId: "" };
  if (search) {
    return (
      <div className="people-nobody">
        <p>
          Nobody here is called “{search}”.
        </p>
        <p className="choices">
          {isNarrowed({ ...query, search: "" })
            ? (
              <Button onClick={() => onQuery(everybody)} variant="outline">
                Look among everyone
              </Button>
            )
            : null}
          {lifecycle === "active"
            ? (
              <a
                className={buttonVariants({ variant: "outline", wrap: true })}
                href={addPersonPath(search)}
              >
                Add “{search}”
              </a>
            )
            : null}
        </p>
      </div>
    );
  }
  const words = [reachOut, starred, tagId].filter(Boolean).length > 1
    ? "Nobody fits all of that."
    : tagId
    ? "Nobody here has this tag."
    : lifecycle === "archived"
    ? "Nobody is archived. Archiving someone takes them off your lists and keeps everything about them."
    : reachOut
    ? "It’s nobody’s turn right now. How often you want to be in touch is set on each person’s page."
    : starred
    ? "Nobody is starred yet. The star beside a name on their page puts them here."
    : undefined;
  return (
    <div className="people-nobody">
      <p>
        {words ?? (
          <>
            Nobody is in here yet. <a href="/app/people/new">Add someone</a>, or
            {" "}
            <a href="/app/settings/import">bring people over from a file</a>.
          </>
        )}
      </p>
    </div>
  );
}

/** Puts the list into the frame its static page holds. */
export async function mountPeople(): Promise<() => void> {
  const root = document.querySelector<HTMLElement>("[data-people]");
  const resolved = root ? await resolveWorkspaceSession() : undefined;
  if (!root || resolved?.status !== "ready") return () => undefined;
  const { session } = resolved;
  return mountIsland(
    root,
    PEOPLE_PAGE_ISLAND,
    <PeoplePage
      lifecycle={root.dataset.people === "archived" ? "archived" : "active"}
      member={memberOf(session)}
      usual={session.preferences?.contactSortOrder === "family_name_asc"
        ? "family-name"
        : "given-name"}
    />,
  );
}
