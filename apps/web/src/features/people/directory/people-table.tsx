/**
 * The people, one per row: who they are, when you were last in touch, and what
 * comes up. A row is a link to the person, or, while people are being chosen,
 * a box to tick. On a phone who they are stands under the name.
 *
 * It is a real table with its roles spelled out, because rows laid out as
 * grids would lose them.
 */

import type {
  PeopleDirectoryPerson,
  PeopleDirectorySort,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { starIcon } from "../../../lib/icons.ts";
import type { Member } from "../../../lib/member.ts";
import { displayPersonName, nameInitials } from "../../../lib/person-name.ts";
import {
  comingUpOf,
  lastContactOf,
  letterOf,
  namesOf,
  type Selection,
  whoOf,
} from "./people-list.ts";

export interface PeopleTableProps {
  readonly id: string;
  /** An answer to another question is on its way. */
  readonly busy: boolean;
  /** Something is being done for whoever is chosen, so nobody else can be. */
  readonly fixed: boolean;
  readonly label: string;
  readonly member: Member;
  readonly onChoose: (person: PeopleDirectoryPerson, chosen: boolean) => void;
  readonly people: readonly PeopleDirectoryPerson[];
  /** Whoever is chosen, while people are being chosen. */
  readonly selection: Selection | undefined;
  readonly sort: PeopleDirectorySort;
  readonly today: string;
}

export function PeopleTable(props: PeopleTableProps) {
  const { people, selection, sort } = props;
  const letters = people.map((person) => letterOf(person, sort));
  const bare = !selection && letters.every((letter) => !letter);
  return (
    <table
      aria-busy={props.busy || undefined}
      aria-label={props.label}
      className="people-table"
      data-bare={bare ? "" : undefined}
      data-choosing={selection ? "" : undefined}
      id={props.id}
      role="table"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">
            <span className="sr-only">
              {selection ? "Chosen" : "First letter"}
            </span>
          </th>
          <th role="columnheader">Name</th>
          <th role="columnheader">Who they are</th>
          <th role="columnheader">Last contact</th>
          <th role="columnheader">Coming up</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {people.map((person, index) => (
          <PersonRow
            chosen={selection?.has(person.id)}
            fixed={props.fixed}
            key={person.id}
            // The letter stands once, at the first of those it is about.
            letter={letters[index] === letters[index - 1]
              ? ""
              : letters[index]!}
            member={props.member}
            onChoose={props.onChoose}
            person={person}
            today={props.today}
          />
        ))}
      </tbody>
    </table>
  );
}

function PersonRow(
  { chosen, fixed, letter, member, onChoose, person, today }:
    & Pick<PeopleTableProps, "fixed" | "member" | "onChoose" | "today">
    & {
      /** Whether they are, while people are being chosen. */
      readonly chosen: boolean | undefined;
      readonly letter: string;
      readonly person: PeopleDirectoryPerson;
    },
) {
  const { name, nickname } = namesOf(person, member.nameOrder);
  const last = lastContactOf(person, today, member);
  const next = comingUpOf(person, today, member);
  const box = `choose-${person.id}`;
  const choosing = chosen !== undefined;
  return (
    <tr
      data-chosen={chosen ? "" : undefined}
      role="row"
      title={last.detail || undefined}
    >
      <td className="people-letter" role="cell">
        {choosing
          ? (
            <input
              checked={chosen}
              disabled={fixed}
              id={box}
              onChange={(event) => onChoose(person, event.target.checked)}
              type="checkbox"
            />
          )
          : <span aria-hidden="true">{letter}</span>}
      </td>
      <td className="people-name" role="cell">
        <span className="people-face">
          <Avatar
            avatar={person.avatar}
            initials={nameInitials(displayPersonName(person, member.nameOrder))}
            ring={last.ring}
            size="sm"
          />
        </span>
        <span>
          {choosing
            ? <label htmlFor={box}>{name}</label>
            : <a href={`/app/people/${person.id}`}>{name}</a>}
          {nickname ? <span className="quiet">{` ${nickname}`}</span> : null}
          {person.isStarred
            ? (
              <>
                <Icon className="icon-filled people-star" path={starIcon} />
                <span className="sr-only">(starred)</span>
              </>
            )
            : null}
        </span>
      </td>
      <td className="people-who" role="cell">
        <span>{whoOf(person)}</span>
      </td>
      <td className="people-last" role="cell">
        {last.lateBy
          ? (
            <span>
              <span className="late">{last.words ?? "Never"}</span>
              <span className="sr-only">({last.lateBy})</span>
            </span>
          )
          : last.words ?? <span className="faint">Never</span>}
      </td>
      <td className="people-next" data-is={next?.is} role="cell">
        {next
          ? (
            <>
              <span>{next.title}</span>
              <span className={next.is === "late" ? "late" : undefined}>
                {next.when}
              </span>
            </>
          )
          : null}
      </td>
    </tr>
  );
}
