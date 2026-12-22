/**
 * What was done with one person: every meeting with them and every note about
 * them, newest first, for all years or for one (`?year=`).
 *
 * The page draws the frame and this draws it again at once, so the title
 * stands before the name in it is known. The chosen year goes into the
 * address and is still there on the way back from somebody else's page.
 */

import { useEffect, useEffectEvent, useState } from "react";
import {
  type ActivityOrNoteInteraction,
  getActivityReport,
  type Interaction,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { LongText } from "@/components/ui/long-text.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import {
  LoadMore,
  mountIsland,
  useLatestRequest,
  useWindowEvents,
} from "../../../islands/core/index.ts";
import {
  CONTACT_ICONS,
  entryOfInteraction,
  entryWords,
} from "../../../lib/contacts.ts";
import { backIcon } from "../../../lib/icons.ts";
import { loadMember, type Member, todayOf } from "../../../lib/member.ts";
import { dayOf, exactTime, formatDay, weekdayDate } from "../../../lib/when.ts";
import { CONTACT_CHANGED_EVENT } from "../../add/events.ts";
import { personData } from "../../add/openers.ts";

export const ACTIVITY_REPORT_ISLAND = "activity-report";

const PAGE_SIZE = 20;
const LIST_ID = "activity-report-list";
/** The earliest year on offer without anything in it. */
const FIRST_YEAR = 2000;

interface Shown {
  readonly cursor: string | undefined;
  readonly items: readonly ActivityOrNoteInteraction[];
}

interface Person {
  readonly archived: boolean;
  readonly id: string;
  readonly name: string;
}

export interface ActivityReportProps {
  readonly personId: string;
  /** The year the address asked for. */
  readonly year?: number | undefined;
}

const instant = (item: Interaction) => Date.parse(entryOfInteraction(item).at);

export function ActivityReport(props: ActivityReportProps) {
  const { personId } = props;
  const [year, setYear] = useState(props.year);
  const [member, setMember] = useState<Member | undefined>(undefined);
  const [person, setPerson] = useState<Person | "missing" | undefined>(
    undefined,
  );
  const [list, setList] = useState<Shown | "failed" | undefined>(undefined);
  const [moreFailed, setMoreFailed] = useState(false);
  const [said, setSaid] = useState("");
  const request = useLatestRequest();

  const ask = async (of: number | undefined, after?: string) => {
    const reader = await loadMember();
    const answer = reader && await request(() =>
      getActivityReport(personId, {
        ...(after ? { cursor: after } : {}),
        limit: PAGE_SIZE,
        ...(of === undefined ? {} : { year: of }),
      }, reader.workspaceId)
    );
    return { after, answer, reader };
  };
  const show = (
    { after, answer, reader }: Awaited<ReturnType<typeof ask>>,
  ) => {
    if (!reader) return setList("failed");
    // Another year was chosen in the meantime.
    if (!answer) return;
    if (!answer.data) {
      if (answer.problem?.status === 404) setPerson("missing");
      else if (after) setMoreFailed(true);
      else setList("failed");
      return;
    }
    const { items, nextCursor, status } = answer.data;
    setMember(reader);
    setPerson({ ...answer.data.person, archived: status === "archived" });
    setList((shown) => {
      const before = after && typeof shown === "object" ? shown.items : [];
      const known = new Set(before.map(({ id }) => id));
      return {
        cursor: nextCursor,
        items: [...before, ...items.filter(({ id }) => !known.has(id))],
      };
    });
  };
  const read = (of: number | undefined, after?: string): Promise<void> => {
    if (!after) setList(undefined);
    setMoreFailed(false);
    setSaid("");
    return ask(of, after).then(show);
  };
  const first = useEffectEvent(() => void ask(year).then(show));
  useEffect(() => first(), []);

  const choose = (value: string) => {
    const chosen = value ? Number(value) : undefined;
    const address = new URL(globalThis.location.href);
    if (value) address.searchParams.set("year", value);
    else address.searchParams.delete("year");
    globalThis.history.replaceState(globalThis.history.state, "", address);
    setYear(chosen);
    void read(chosen);
  };

  // What was just saved belongs in the list when it is about this person and
  // from a time the list already covers; otherwise the page says it was saved.
  useWindowEvents([CONTACT_CHANGED_EVENT], (event) => {
    const record = (event as CustomEvent<Interaction | undefined>).detail;
    if (!record || typeof list !== "object") return;
    if (record.kind !== "activity" && record.kind !== "note") return;
    const at = instant(record);
    const { people } = entryOfInteraction(record);
    if (!people.some(({ id }) => id === personId)) return;
    // The server counts a year in universal time.
    if (year !== undefined && new Date(at).getUTCFullYear() !== year) return;
    const others = list.items.filter(({ id }) => id !== record.id);
    const older = others.findIndex((item) => instant(item) < at);
    if (older < 0 && list.cursor) return;
    const place = older < 0 ? others.length : older;
    event.preventDefault();
    setList({
      ...list,
      items: [...others.slice(0, place), record, ...others.slice(place)],
    });
    setSaid("Saved.");
  });

  if (person === "missing") return <NobodyHere />;
  const items = typeof list === "object" ? list.items : [];
  let content = <Loading lines={6} />;
  if (list === "failed") {
    content = (
      <Failed onRetry={() => void read(year)}>
        What you did together didn’t load.
      </Failed>
    );
  } else if (list && member && person) {
    content = (
      <>
        <div className="report-list" id={LIST_ID}>
          {months(items, member).map(({ entries, heading }) => (
            <section aria-label={heading} key={heading}>
              <h2 className="report-month">{heading}</h2>
              <ul>
                {entries.map((item) => (
                  <Entry
                    item={item}
                    key={item.id}
                    member={member}
                    person={person}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
        {items.length === 0
          ? (
            <p className="quiet">
              {year === undefined
                ? "Nothing yet. Meetings and notes you write down show up here."
                : `Nothing in ${year}.`}
            </p>
          )
          : null}
        {moreFailed
          ? (
            <Failed onRetry={() => void read(year, list.cursor)}>
              The earlier ones didn’t load.
            </Failed>
          )
          : null}
        <LoadMore
          controls={LIST_ID}
          cursor={moreFailed ? undefined : list.cursor}
          label="Show earlier"
          list="activity-report"
          onLoad={(cursor) => read(year, cursor)}
        />
      </>
    );
  }
  return (
    <>
      <a className="crumb" href={`/app/people/${personId}`}>
        <Icon path={backIcon} />
        {person?.name ?? "Back"}
      </a>
      <header className="page-head">
        <h1 tabIndex={-1}>
          What you did {person ? `with ${shortName(person.name)}` : "together"}
        </h1>
        <div className="page-actions">
          <select
            aria-label="Year"
            className="chip report-year"
            onChange={(event) => choose(event.target.value)}
            value={year ?? ""}
          >
            <option value="">All years</option>
            {yearsWith(year, items).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          {person?.archived ? null : (
            <Button
              data-add="contact"
              disabled={!person}
              type="button"
              {...(person ? personData(person) : {})}
            >
              Log contact
            </Button>
          )}
        </div>
      </header>
      {content}
      <p className="sr-only" role="status">{said}</p>
    </>
  );
}

function NobodyHere() {
  return (
    <div className="form">
      <h1 tabIndex={-1}>Nobody here</h1>
      <p className="quiet">
        This person isn’t here. They may have been deleted, or merged into
        somebody else.
      </p>
      <p>
        <a
          className={buttonVariants({ variant: "outline" })}
          href="/app/people"
        >
          All people
        </a>
      </p>
    </div>
  );
}

const AND = new Intl.ListFormat("en", { type: "conjunction" });

function Entry(
  props: {
    readonly item: ActivityOrNoteInteraction;
    readonly member: Member;
    readonly person: Person;
  },
) {
  const { item, member, person } = props;
  const entry = entryOfInteraction(item);
  const others = entry.people.filter(({ id }) => id !== person.id);
  const words = entryWords({
    ...entry,
    // A saved meeting names its category without an id.
    category: item.kind === "activity" && item.activityType
      ? { id: "", name: item.activityType }
      : undefined,
    // Whoever else was there is a link here, so the words leave them out.
    people: [],
  }, person);
  const company = others.length === 0
    ? null
    : AND.formatToParts(others.map(({ id }) => id)).map(({ value }) => {
      const other = others.find(({ id }) => id === value);
      return other
        ? <a href={`/app/people/${other.id}`} key={other.id}>{other.name}</a>
        : value;
    });
  return (
    <li className="report-entry">
      <time dateTime={entry.at} title={exactTime(entry.at, member)}>
        {weekdayDate(dayOf(entry.at, member.effectiveTimezone), member.locale)}
      </time>
      <Icon path={CONTACT_ICONS[entry.kind]} />
      <div>
        {words.title
          ? (
            <p>
              <b>{words.title}</b>
            </p>
          )
          : null}
        {words.text ? <LongText>{words.text}</LongText> : null}
        {company || words.details.length > 0
          ? (
            <p className="small quiet">
              {company ? <>with {company}</> : null}
              {company && words.details.length > 0 ? " · " : null}
              {words.details.join(" · ")}
            </p>
          )
          : null}
      </div>
    </li>
  );
}

/** "John" of "John Doe". What is not plainly a first name stays whole. */
function shortName(name: string): string {
  const words = name.trim().split(/\s+/u);
  return words.length === 2 ? words[0]! : name;
}

/** The years to choose from: the recent ones, and any that is in use. */
function yearsWith(
  chosen: number | undefined,
  items: readonly ActivityOrNoteInteraction[],
): readonly number[] {
  const now = new Date().getFullYear();
  const years = new Set(
    Array.from({ length: now - FIRST_YEAR + 1 }, (_, index) => now - index),
  );
  if (chosen !== undefined) years.add(chosen);
  for (const item of items) years.add(new Date(instant(item)).getUTCFullYear());
  return [...years].sort((one, other) => other - one);
}

/** The entries under their months, in the order they came. */
function months(items: readonly ActivityOrNoteInteraction[], member: Member) {
  const thisYear = todayOf(member).slice(0, 4);
  const found: { entries: ActivityOrNoteInteraction[]; heading: string }[] = [];
  for (const item of items) {
    const day = dayOf(entryOfInteraction(item).at, member.effectiveTimezone);
    const heading = formatDay(day, member.locale, {
      month: "long",
      ...(day.startsWith(thisYear) ? {} : { year: "numeric" }),
    });
    const last = found.at(-1);
    if (last?.heading === heading) last.entries.push(item);
    else found.push({ entries: [item], heading });
  }
  return found;
}

/** The year an address asks for, when it names one. */
export function reportYear(search: string): number | undefined {
  const year = Number(new URLSearchParams(search).get("year"));
  return Number.isInteger(year) && year > 0 && year < 10_000 ? year : undefined;
}

/** The person whose report an address names. */
export function reportPerson(path: string): string | undefined {
  return /^\/app\/people\/([0-9a-f-]{36})\/activity-report\/?$/iu
    .exec(path)?.[1];
}

/** Draws the report over the frame the page drew (`[data-activity-report]`). */
export function mountActivityReport(root: ParentNode = document): () => void {
  const region = root.querySelector<HTMLElement>("[data-activity-report]");
  const { pathname, search } = globalThis.location;
  const personId = reportPerson(pathname);
  if (!region || !personId) return () => undefined;
  return mountIsland(
    region,
    ACTIVITY_REPORT_ISLAND,
    <ActivityReport personId={personId} year={reportYear(search)} />,
  );
}
