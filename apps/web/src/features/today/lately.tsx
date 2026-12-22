/** What was written down last, about everyone, newest first. */

import { useState } from "react";
import type { Interaction } from "../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import {
  CONTACT_ICONS,
  type ContactEntry,
  entryOfInteraction,
  entryWords,
} from "../../lib/contacts.ts";
import type { Member } from "../../lib/member.ts";
import { dayOf, exactTime, pastHead } from "../../lib/when.ts";

const FIRST = 6;

/** The part of a person's page each kind of contact stands in. */
const SECTIONS: Readonly<Record<ContactEntry["kind"], string>> = {
  activity: "activities",
  call: "calls",
  conversation: "conversations",
  "life-event": "life-events",
  note: "notes",
};

export function Lately(
  { items, member, today }: {
    readonly items: readonly Interaction[];
    readonly member: Member;
    readonly today: string;
  },
) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = (all ? items : items.slice(0, FIRST)).map(entryOfInteraction);
  const more = items.length - shown.length;
  const heads = shown.map(({ at }) =>
    pastHead(dayOf(at, member.effectiveTimezone), today, member.locale)
  );
  return (
    <section aria-labelledby="today-lately" className="section today-lately">
      <h2 id="today-lately">Lately</h2>
      <ul>
        {shown.map((entry, index) => (
          <li key={entry.id}>
            <time dateTime={entry.at} title={exactTime(entry.at, member)}>
              {/* A day is said once, beside the first of what it holds. */}
              <span
                className={heads[index] === heads[index - 1]
                  ? "sr-only"
                  : undefined}
              >
                {heads[index]}
              </span>
            </time>
            <Icon path={CONTACT_ICONS[entry.kind]} />
            <p>
              <Words entry={entry} />
            </p>
          </li>
        ))}
      </ul>
      {more > 0
        ? (
          <button
            className="text-link today-more"
            onClick={() => setAll(true)}
            type="button"
          >
            {more} more
          </button>
        )
        : null}
    </section>
  );
}

/** Who is said in bold, before what happened, or after "with". */
function Words({ entry }: { readonly entry: ContactEntry }) {
  const { fromThem, kind, people } = entry;
  const names = people.length > 0
    ? <Names people={people} section={SECTIONS[kind]} />
    : null;
  const { text, title } = entryWords(entry, {
    ...people[0],
    name: people[0]?.name ?? "Someone",
  });
  const words = title ?? text;
  if (kind === "activity") {
    return (
      <>
        {words}
        {names ? " with " : null}
        {names}
      </>
    );
  }
  if (kind === "call" && !entry.text && names) {
    return fromThem ? <>{names} called</> : <>You called {names}</>;
  }
  return <>{names} {words}</>;
}

function Names(
  { people, section }: {
    readonly people: ContactEntry["people"];
    readonly section: string;
  },
) {
  const said = people.length > 3 ? people.slice(0, 2) : people;
  const rest = people.length - said.length;
  const last = said.length - 1;
  return (
    <>
      {said.map(({ id, name }, index) => (
        <span key={id}>
          {index === 0 ? "" : index < last || rest > 0 ? ", " : " and "}
          <a href={`/app/people/${id}?section=${section}`}>{name}</a>
        </span>
      ))}
      {rest > 0 ? ` and ${rest} more` : null}
    </>
  );
}
