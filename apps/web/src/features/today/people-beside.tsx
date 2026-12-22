/** Beside the agenda: who to write or call, and what to come back to. */

import { useState } from "react";
import type {
  NoteInteraction,
  TodayRecentPeople,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import { firstLine, peopleWords } from "../../lib/contacts.ts";
import type { Member } from "../../lib/member.ts";
import { nameInitials } from "../../lib/person-name.ts";
import { rhythmWords, ringOf } from "../../lib/rhythm.ts";
import { exactTime } from "../../lib/when.ts";
import { personData } from "../add/openers.ts";
import type { Agenda } from "./agenda.ts";

const FIRST_TO_REACH = 6;
/** How many stand there while it is nobody's turn. */
const FIRST_NEXT = 3;
const FACES = 5;
const FIRST_NOTES = 4;

export function ReachOutList(
  { agenda: { next, reachOut, waiting }, member, today }: {
    readonly agenda: Pick<Agenda, "next" | "reachOut" | "waiting">;
    readonly member: Member;
    readonly today: string;
  },
) {
  const [all, setAll] = useState(false);
  const items = reachOut.length > 0 ? reachOut : next.slice(0, FIRST_NEXT);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, FIRST_TO_REACH);
  const more = items.length - shown.length;
  return (
    <section aria-labelledby="today-reach" className="section">
      <h2 id="today-reach">
        {waiting ? "Time to reach out" : "Next to reach out"}
      </h2>
      <ul className="rows">
        {shown.map((item) => {
          const { person } = item;
          const rhythm = { ...item, nextDueAt: item.dueAt };
          const { every, late, next } = rhythmWords(rhythm, today, member);
          return (
            <li key={item.id}>
              <Avatar
                avatar={person.avatar}
                initials={nameInitials(person.name)}
                ring={ringOf(rhythm, today, member)}
              />
              <div className="row-main">
                <a className="today-person" href={`/app/people/${person.id}`}>
                  {person.name}
                </a>
                <p className="row-note" title={exactTime(item.dueAt, member)}>
                  <span className={late ? "late" : undefined}>{next}</span>
                  {` · ${every}`}
                </p>
              </div>
              <button
                aria-label={`Log contact with ${person.name}`}
                className={buttonVariants({ variant: "outline" })}
                data-add="contact"
                data-kind="call"
                type="button"
                {...personData(person)}
              >
                Log
              </button>
            </li>
          );
        })}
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

export function RecentFaces(
  { people }: { readonly people: TodayRecentPeople["people"] },
) {
  if (people.length === 0) return null;
  return (
    <section aria-labelledby="today-recent" className="section">
      <h2 id="today-recent">Recently opened</h2>
      <ul className="faces">
        {people.slice(0, FACES).map(({ avatar, id, name }) => (
          <li key={id}>
            <a href={`/app/people/${id}`}>
              <Avatar avatar={avatar} initials={nameInitials(name)} size="lg" />
              <span>{name}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PinnedNotes(
  { notes }: { readonly notes: readonly NoteInteraction[] },
) {
  const [all, setAll] = useState(false);
  if (notes.length === 0) return null;
  const shown = all ? notes : notes.slice(0, FIRST_NOTES);
  const more = notes.length - shown.length;
  return (
    <section aria-labelledby="today-pinned" className="section">
      <h2 id="today-pinned">Pinned notes</h2>
      <ul className="today-notes">
        {shown.map(({ body, id, participants = [] }) => {
          const { text, title } = firstLine(body);
          const words = <span className="today-note">{title ?? text}</span>;
          const [person] = participants;
          return (
            <li key={id}>
              {person
                ? (
                  <a href={`/app/people/${person.id}?section=notes`}>
                    {words}
                    <span className="row-note">
                      {peopleWords(participants.map(({ name }) => name))}
                    </span>
                  </a>
                )
                : words}
            </li>
          );
        })}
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
