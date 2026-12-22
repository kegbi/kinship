/**
 * The history of a workspace, or of one person: who did what, newest first,
 * under the day it happened. The filters stand in one line and act at once.
 * Only owners and admins may read it, and the server decides that.
 */

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  type AuditEvent,
  type AuditHistory,
  getWorkspaceMembers,
  listPersonAudit,
  listWorkspaceAudit,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  type ApiCall,
  type ApiState,
  LoadMore,
  mountIsland,
  useApi,
  useLatestRequest,
} from "../../islands/core/index.ts";
import { backIcon, chevronDownIcon } from "../../lib/icons.ts";
import { type Member, memberOf, todayOf } from "../../lib/member.ts";
import { clockTime, exactTime } from "../../lib/when.ts";
import { resolveWorkspaceSession } from "../../lib/workspace-context.ts";
import { OnDemandMenu } from "../../components/ui/on-demand-menu.tsx";
import {
  filterKey,
  type Filters,
  historyDays,
  historyInput,
  NO_FILTERS,
  type Span,
  SPANS,
} from "./audit.ts";
import {
  kindGroups,
  type MemberNames,
  needsMembers,
  type Piece,
  tell,
} from "./sentences.ts";

export const AUDIT_HISTORY_ISLAND = "audit-history";

const LIST_ID = "history-events";

/** Who is reading, with the ID the events know them by. */
interface Reader {
  readonly member: Member;
  readonly self: string;
}

function useReader(): Reader | "failed" | undefined {
  const [reader, setReader] = useState<Reader | "failed" | undefined>();
  useEffect(() => {
    let live = true;
    void resolveWorkspaceSession().then((answer) => {
      if (!live) return;
      setReader(
        answer.status === "ready"
          ? { member: memberOf(answer.session), self: answer.session.member.id }
          : "failed",
      );
    });
    return () => {
      live = false;
    };
  }, []);
  return reader;
}

export function AuditHistoryPage(
  { personId }: { readonly personId?: string | undefined },
) {
  const reader = useReader();
  if (reader === "failed") {
    return <Failed>This page didn’t load. Open it again.</Failed>;
  }
  return reader ? <History {...reader} personId={personId} /> : <Loading />;
}

interface HistoryProps extends Reader {
  /** The one person the page is about. */
  readonly personId?: string | undefined;
}

function History({ member, personId, self }: HistoryProps) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [about, setAbout] = useState<AuditHistory | undefined>();
  // The members are read only once a name is missing or asked for.
  const [wanted, setWanted] = useState(false);
  const read = useMemo(
    () => wanted ? () => getWorkspaceMembers(member.workspaceId) : undefined,
    [member.workspaceId, wanted],
  );
  const members = useApi(read);
  const names = useMemo<MemberNames>(() => ({
    all: members.data &&
      new Map(members.data.members.map(({ email, id, name }) => [
        id,
        name || email,
      ])),
    self,
  }), [members.data, self]);
  return (
    <>
      {personId
        ? (
          <>
            <a className="crumb" href={`/app/people/${personId}`}>
              <Icon path={backIcon} />
              {about?.person?.name ?? "Back"}
            </a>
            <header className="page-head">
              <h1>History of changes</h1>
              {about?.status === "archived"
                ? <span className="tag">Archived</span>
                : null}
            </header>
          </>
        )
        : null}
      <FilterLine
        filters={filters}
        member={member}
        names={names}
        namesAre={members.status}
        onChange={setFilters}
        onNames={() => setWanted(true)}
        onePerson={personId !== undefined}
      />
      <Events
        filters={filters}
        key={filterKey(filters)}
        member={member}
        names={names}
        onNames={() => setWanted(true)}
        onRead={setAbout}
        personId={personId}
      />
    </>
  );
}

/** Marks a filter that is narrowing the list. */
const on = (active: boolean) => active ? { "data-on": "" } : {};

const loadAboutMenu = async () => (await import("./about-menu.tsx")).AboutMenu;
const loadMemberMenu = async () =>
  (await import("./member-menu.tsx")).MemberMenu;

function FilterLine(
  props: {
    readonly filters: Filters;
    readonly member: Member;
    readonly names: MemberNames;
    readonly namesAre: ApiState<unknown>["status"];
    readonly onChange: (filters: Filters) => void;
    /** The members' names are wanted now. */
    readonly onNames: () => void;
    readonly onePerson: boolean;
  },
) {
  const { filters, member, names, onChange, onePerson } = props;
  const { action, by, person, span } = filters;
  const line = useRef<HTMLDivElement>(null);
  const change = (next: Partial<Filters>) => onChange({ ...filters, ...next });
  const about = person?.name ?? "anyone";
  const doer = by?.name ?? "anyone";
  const kinds = useMemo(() => kindGroups(onePerson), [onePerson]);
  const day = (name: "from" | "to", label: string) => (
    <label>
      {label}
      <input
        defaultValue={filters[name]}
        max={todayOf(member)}
        min="1900-01-01"
        name={name}
        // A year typed digit by digit is a date before it is finished.
        onChange={({ currentTarget: { validity, value } }) => {
          if (validity.valid) change({ [name]: value });
        }}
        type="date"
      />
    </label>
  );
  return (
    <>
      <div
        aria-label="Show"
        className="choices history-filters"
        ref={line}
        role="group"
      >
        {onePerson ? null : (
          <OnDemandMenu
            aria-label={`About: ${about}`}
            className="chip"
            load={loadAboutMenu}
            menu={{
              member,
              onChoose: (next) =>
                change({ person: next && { id: next.id, name: next.name } }),
              value: person,
            }}
            opens="list"
            {...on(person !== undefined)}
          >
            <span className="choice-name">About {about}</span>
            <Icon path={chevronDownIcon} />
          </OnDemandMenu>
        )}
        <OnDemandMenu
          aria-label={`Done by: ${doer}`}
          className="chip"
          load={loadMemberMenu}
          menu={{
            names,
            namesAre: props.namesAre,
            onChoose: (next) => change({ by: next }),
            onOpen: props.onNames,
            value: by,
          }}
          opens="menu"
          {...on(by !== undefined)}
        >
          <span className="choice-name">
            By {by?.id === names.self ? "you" : doer}
          </span>
          <Icon path={chevronDownIcon} />
        </OnDemandMenu>
        <select
          aria-label="What"
          className="chip"
          onChange={(event) => change({ action: event.currentTarget.value })}
          value={action}
          {...on(action !== "")}
        >
          <option value="">Everything</option>
          {kinds.map((group) => (
            <optgroup key={group.name} label={group.name}>
              {group.kinds.map((kind) => (
                <option key={kind.action} value={kind.action}>
                  {kind.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select
          aria-label="When"
          className="chip"
          onChange={(event) =>
            change({
              from: "",
              span: event.currentTarget.value as Span,
              to: "",
            })}
          value={span}
          {...on(span !== "any")}
        >
          {SPANS.map((option) => (
            <option key={option.span} value={option.span}>
              {option.label}
            </option>
          ))}
        </select>
        {filterKey(filters) === filterKey(NO_FILTERS) ? null : (
          <button
            className="add-more"
            onClick={() => {
              onChange(NO_FILTERS);
              line.current?.querySelector("button")?.focus();
            }}
            type="button"
          >
            Clear
          </button>
        )}
      </div>
      {span === "between"
        ? (
          <div className="history-days">
            {day("from", "From")}
            {day("to", "Until")}
          </div>
        )
        : null}
    </>
  );
}

/** Why there is no history to show. */
function refusal(state: ApiState<AuditHistory>, personId?: string): string {
  switch (state.problem?.status) {
    case 403:
      return "Only an owner or an admin of this workspace can see this.";
    case 404:
      return personId
        ? "This person is no longer in this workspace."
        : "Who you chose is no longer in this workspace.";
    default:
      return "The history didn’t load.";
  }
}

function Events(
  props: {
    readonly filters: Filters;
    readonly member: Member;
    readonly names: MemberNames;
    readonly onNames: () => void;
    readonly onRead: (page: AuditHistory) => void;
    readonly personId?: string | undefined;
  },
) {
  const { filters, member, names, personId } = props;
  const today = todayOf(member);
  // One search from its first page to its last, also past midnight.
  const [read] = useState(() => {
    const input = historyInput(filters, member, today);
    return (cursor?: string): ApiCall<AuditHistory> => () => {
      const asked = { ...input, ...(cursor ? { cursor } : {}) };
      return personId
        ? listPersonAudit(personId, asked, member.workspaceId)
        : listWorkspaceAudit(asked, member.workspaceId);
    };
  });
  const first = useApi(useMemo(() => read(), [read]));
  const [older, setOlder] = useState<readonly AuditHistory[]>([]);
  const [stuck, setStuck] = useState(false);
  const request = useLatestRequest();
  const pages = first.data ? [first.data, ...older] : [];
  const events = pages.flatMap(({ items }) => items);
  const nameless = events.some((event) => needsMembers(event, names.self));

  const answered = useEffectEvent(props.onRead);
  const unnamed = useEffectEvent(props.onNames);
  useEffect(() => {
    if (first.data) answered(first.data);
  }, [first.data]);
  useEffect(() => {
    if (nameless) unnamed();
  }, [nameless]);

  const more = async (cursor: string) => {
    setStuck(false);
    const answer = await request(read(cursor));
    if (answer?.data) setOlder([...older, answer.data]);
    else if (answer?.problem?.status === 409) {
      // The event the next page follows is gone; the list starts again.
      setOlder([]);
      first.reload();
    } else if (answer) setStuck(true);
  };

  if (first.status === "loading") return <Loading lines={6} />;
  if (!first.data) {
    return <Failed onRetry={first.reload}>{refusal(first, personId)}</Failed>;
  }
  if (events.length === 0) {
    return (
      <p className="quiet" role="status">
        {filterKey(filters) === filterKey(NO_FILTERS)
          ? "Nothing has happened here yet."
          : "Nothing like that has happened."}
      </p>
    );
  }
  return (
    <>
      <h2 className="sr-only">What happened</h2>
      <div className="history-list" id={LIST_ID}>
        {historyDays(events, member, today).map((day) => (
          <section className="day" key={day.head}>
            <h3>
              {day.head} <small>{day.note}</small>
            </h3>
            <ul>
              {day.events.map((event) => (
                <EventRow
                  event={event}
                  key={event.id}
                  member={member}
                  names={names}
                  personId={personId}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {stuck ? <Failed>What happened before didn’t load.</Failed> : null}
      <LoadMore
        controls={LIST_ID}
        cursor={pages.at(-1)?.nextCursor}
        label="Show earlier"
        list="audit"
        onLoad={more}
      />
    </>
  );
}

function EventRow(
  { event, member, names, personId }: {
    readonly event: AuditEvent;
    readonly member: Member;
    readonly names: MemberNames;
    readonly personId?: string | undefined;
  },
) {
  const { changes, icon, line } = tell(event, names);
  // On a person's own page their name leads nowhere new.
  const words = (pieces: readonly Piece[]) =>
    pieces.map((piece, index) => {
      if (typeof piece === "string") return piece;
      return piece.id && piece.id !== personId
        ? <a href={`/app/people/${piece.id}`} key={index}>{piece.name}</a>
        : <b key={index}>{piece.name}</b>;
    });
  return (
    <li className="item">
      <Icon path={icon} />
      <div>
        <p>{words(line)}</p>
        {changes.length > 0
          ? (
            <details>
              <summary className="add-more">
                What changed <Icon path={chevronDownIcon} />
              </summary>
              {changes.map((change, index) => (
                <p className="row-note" key={index}>{words(change)}</p>
              ))}
            </details>
          )
          : null}
      </div>
      <time
        className="item-when"
        dateTime={event.occurredAt}
        title={exactTime(event.occurredAt, member)}
      >
        {clockTime(event.occurredAt, member)}
      </time>
    </li>
  );
}

/** Mounts the history a page holds a place for. */
export function mountAuditHistory(
  personId?: string,
  root: ParentNode = document,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-audit-history]");
  if (!container) return () => undefined;
  return mountIsland(
    container,
    AUDIT_HISTORY_ISLAND,
    <AuditHistoryPage personId={personId} />,
  );
}
