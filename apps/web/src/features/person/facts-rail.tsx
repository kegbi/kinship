/**
 * What is known about a person, in the order one needs it before a call. A
 * block stands here only while it holds something; everything that could be
 * added is behind one button. A line opens what it can be used for, or, when
 * the only thing to do is to change it, that at once.
 */

import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  NoteInteraction,
  PersonRail,
  PersonTimelineItem,
  ProfileFactSectionId,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Actions } from "@/components/ui/actions.tsx";
import { Avatar } from "@/components/ui/avatar.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { LongText } from "@/components/ui/long-text.tsx";
import { Failed } from "@/components/ui/states.tsx";
import { toast } from "../../islands/core/index.ts";
import {
  addIcon,
  cakeIcon,
  callIcon,
  clockIcon,
  coffeeIcon,
  copyIcon,
  fileIcon,
  foodIcon,
  giftIcon,
  linkIcon,
  moneyIcon,
  noteIcon,
  peopleIcon,
  petIcon,
  pinIcon,
  starIcon,
  tagIcon,
  workIcon,
} from "../../lib/icons.ts";
import { firstLine } from "../../lib/contacts.ts";
import { nameInitials } from "../../lib/person-name.ts";
import { DATE_ICONS, dateNote, dateWords, sortDates } from "./dates.ts";
import {
  addressLine,
  contactLines,
  contactVerb,
  type FactLine,
  factsOf,
  latestWorkFirst,
  petLine,
  workLine,
} from "./facts.ts";
import { closestFirst } from "./family.ts";
import { useHandOver } from "./focus.ts";
import { type PersonDialog, sectionIsOn, usePerson } from "./person-context.ts";
import type { PersonBlock } from "./sections.ts";

/** How many of the family stand here before the rest is asked for. */
const FAMILY_SHOWN = 8;

/** The records of a section, and the options they name; none when it is off. */
function useFacts(section: ProfileFactSectionId) {
  const answer = usePerson().rail[section];
  return answer.status === "ready"
    ? { options: answer.value.options, records: answer.value.records }
    : { options: [], records: [] };
}

export function FactsRail(
  { asked }: {
    /** The block a link asked for; it stands here even without anything. */
    readonly asked?: PersonBlock | undefined;
  },
) {
  const { archived, member, open, person, rail, summary, today } = usePerson();
  const { locale } = member;

  const contacts = useFacts("contact-methods");
  const methods = factsOf(contacts.records, "contact-methods");
  const ways = contactLines(
    methods,
    contacts.options,
    summary?.primaryContactMethods,
  );
  const places = useFacts("addresses");
  const addresses = factsOf(places.records, "addresses");
  const work = latestWorkFirst(factsOf(useFacts("work").records, "work"));
  const [met] = factsOf(useFacts("first-meeting").records, "first-meeting");
  const [food] = factsOf(
    useFacts("food-preferences").records,
    "food-preferences",
  );
  const animals = useFacts("pets");
  const pets = factsOf(animals.records, "pets");
  const dates = rail["important-dates"].status === "ready"
    ? sortDates(rail["important-dates"].value.dates)
    : [];
  const family = rail.relationships.status === "ready"
    ? closestFirst(rail.relationships.value.list.relationships)
    : [];
  const pinned = rail.notes.status === "ready" ? rail.notes.value.items : [];
  const eats = food?.value.foodPreferences?.split(/\n+/u)
    .map((line) => line.trim()).filter(Boolean) ?? [];

  const change = (dialog: PersonDialog) =>
    archived ? undefined : () => open(dialog);
  const blocks: readonly Block[] = [
    {
      block: "know",
      content: (
        <ul className="person-know">
          {eats.map((line, index) => (
            <Line
              key={index}
              onOpen={change({
                id: food!.id,
                is: "fact",
                section: "food-preferences",
              })}
              text={line}
            />
          ))}
          {pinned.map((note) => (
            <Line
              key={note.id}
              onOpen={change({ is: "entry", item: noteItem(note) })}
              text={firstLine(note.body).title ?? note.body}
            />
          ))}
        </ul>
      ),
      has: eats.length + pinned.length > 0,
      parts: ["food-preferences", "notes"],
      title: "Good to know",
    },
    {
      block: "contact",
      content: (
        <ul>
          {methods.map((method, index) => (
            <UsefulLine
              key={method.id}
              line={ways[index]!}
              onEdit={change({
                id: method.id,
                is: "fact",
                section: "contact-methods",
              })}
            />
          ))}
          {addresses.map((address) => (
            <UsefulLine
              key={address.id}
              line={addressLine(address, places.options)}
              onEdit={change({
                id: address.id,
                is: "fact",
                section: "addresses",
              })}
            />
          ))}
        </ul>
      ),
      has: methods.length + addresses.length > 0,
      parts: ["contact-methods", "addresses"],
      title: "Contact",
    },
    {
      block: "family",
      content: <Family family={family} />,
      has: family.length > 0,
      parts: ["relationships"],
      title: "Family and friends",
    },
    {
      block: "dates",
      content: (
        <ul>
          {dates.map((date) => (
            <Line
              icon={DATE_ICONS[date.kind]}
              key={date.id}
              note={dateNote(date, today, locale, {
                deceased: person.isDeceased,
              })}
              onOpen={change({ date, is: "date" })}
              said={date.notes}
              text={dateWords(date, locale)}
            />
          ))}
        </ul>
      ),
      has: dates.length > 0,
      parts: ["important-dates"],
      title: "Dates",
    },
    {
      block: "work",
      content: (
        <ul>
          {work.map((job) => (
            <Line
              {...workLine(job, locale)}
              key={job.id}
              onOpen={change({ id: job.id, is: "fact", section: "work" })}
            />
          ))}
        </ul>
      ),
      has: work.length > 0,
      parts: ["work"],
      title: "Work",
    },
    {
      block: "met",
      content: met ? <Met fact={met} /> : null,
      has: met !== undefined,
      parts: ["first-meeting"],
      title: "How you met",
    },
    {
      block: "pets",
      content: (
        <ul>
          {pets.map((pet) => (
            <Line
              {...petLine(pet, animals.options)}
              key={pet.id}
              onOpen={change({ id: pet.id, is: "fact", section: "pets" })}
            />
          ))}
        </ul>
      ),
      has: pets.length > 0,
      parts: ["pets"],
      title: "Pets",
    },
  ];
  const isMissing = (parts: readonly Part[]) =>
    parts.some((part) =>
      rail[part].status === "unavailable" || rail[part].status === "forbidden"
    );
  const isOff = (parts: readonly Part[]) =>
    parts.every((part) => rail[part].status === "hidden");
  const isEmpty = !blocks.some(({ has, parts }) => has || isMissing(parts));
  return (
    <aside aria-label="Details" className="person-rail">
      {blocks.map(({ block, content, has, parts, title }) =>
        has || block === asked || isMissing(parts)
          ? (
            <section aria-labelledby={`person-${block}`} key={block}>
              <h2 id={`person-${block}`} tabIndex={-1}>{title}</h2>
              {has ? content : null}
              {isMissing(parts)
                ? <Missing block={block} parts={parts} />
                : has
                ? null
                : (
                  <p className="quiet small">
                    {isOff(parts)
                      ? "Turned off in this workspace."
                      : "Nothing yet."}
                  </p>
                )}
            </section>
          )
          : null
      )}
      {isEmpty && !archived ? <FirstFacts /> : null}
      <Tags />
    </aside>
  );
}

type Part = keyof PersonRail;

interface Block {
  readonly block: PersonBlock;
  readonly content: ReactNode;
  readonly has: boolean;
  /** What of the answer it draws. */
  readonly parts: readonly Part[];
  readonly title: string;
}

/** Something is known here that did not come with the rest. */
function Missing(
  { block, parts }: {
    readonly block?: PersonBlock;
    readonly parts: readonly Part[];
  },
) {
  const { rail, refresh } = usePerson();
  const root = useHandOver<HTMLDivElement>(block);
  return (
    <div ref={root}>
      {parts.some((part) => rail[part].status === "unavailable")
        ? <Failed onRetry={() => void refresh()}>This didn’t load.</Failed>
        : <p className="quiet small">Only an owner or admin can see this.</p>}
    </div>
  );
}

function noteItem(note: NoteInteraction): PersonTimelineItem {
  return {
    datePrecision: "full",
    excerpt: note.body,
    id: note.id,
    isFavorited: note.isFavorited,
    kind: "note",
    occurredAt: note.createdAt,
    ...(note.updatedAt ? { updatedAt: note.updatedAt } : {}),
  };
}

/** One line; pressing it changes it. */
function Line(
  props: Omit<FactLine, "href" | "icon"> & {
    readonly icon?: string | undefined;
    readonly onOpen?: (() => void) | undefined;
  },
) {
  return (
    <li>
      {props.icon ? <Icon path={props.icon} /> : null}
      {props.onOpen
        ? (
          <button
            aria-haspopup="dialog"
            className="person-line"
            onClick={props.onOpen}
            type="button"
          >
            {props.text}
          </button>
        )
        : <span className="person-line">{props.text}</span>}
      <Beside {...props} />
    </li>
  );
}

/** The quiet word at the end of a line, and under it what was written. */
function Beside(
  { note, noteTitle, said }: Pick<FactLine, "note" | "noteTitle" | "said">,
) {
  return (
    <>
      {note
        ? <span className="person-note" title={noteTitle}>{note}</span>
        : null}
      {said
        ? (
          <div className="person-said">
            <LongText>{said}</LongText>
          </div>
        )
        : null}
    </>
  );
}

/** One line with something to do on it: a number to call, a place to find. */
function UsefulLine(
  { line, onEdit }: {
    readonly line: FactLine;
    readonly onEdit?: (() => void) | undefined;
  },
) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line.text);
      toast("Copied.", "success");
    } catch {
      toast("Your browser didn’t allow copying.", "error");
    }
  };
  const map = line.href?.includes("openstreetmap.org");
  return (
    <li>
      <Icon path={line.icon} />
      <Actions
        align="start"
        className="person-line"
        label={line.text}
        of={[
          !!line.href && {
            href: line.href,
            icon: map ? pinIcon : linkIcon,
            name: map ? "Show on a map" : contactVerb(line.href),
          },
          { icon: copyIcon, name: "Copy", onSelect: () => void copy() },
          !!onEdit && { icon: noteIcon, name: "Edit", onSelect: onEdit },
        ]}
      >
        {line.text}
      </Actions>
      <Beside {...line} />
    </li>
  );
}

function Family(
  { family }: { readonly family: ReturnType<typeof closestFirst> },
) {
  const { archived, firstName, open } = usePerson();
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const shown = all ? family : family.slice(0, FAMILY_SHOWN);
  const showAll = () => {
    flushSync(() => setAll(true));
    // The button is gone now; the first of those it brought takes the focus.
    list.current?.children[FAMILY_SHOWN]
      ?.querySelector<HTMLElement>("a,button")?.focus();
  };
  return (
    <>
      <ul ref={list}>
        {shown.map(({ display, id }) => {
          const name = display.name ?? "Somebody";
          return (
            <li key={id}>
              <Avatar
                avatar={display.avatar}
                initials={nameInitials(name)}
                size="xs"
              />
              <a
                className="person-relative"
                href={`/app/people/${display.personId}`}
              >
                {name}
              </a>
              {archived
                ? <span className="person-note">{display.label}</span>
                : (
                  <button
                    aria-haspopup="dialog"
                    aria-label={`${display.label}: change how ${name} and ${firstName} are related`}
                    className="person-note"
                    onClick={() => open({ id, is: "relationship" })}
                    type="button"
                  >
                    {display.label}
                  </button>
                )}
            </li>
          );
        })}
      </ul>
      {family.length > shown.length
        ? (
          <button className="add-more" onClick={showAll} type="button">
            Show all {family.length}
          </button>
        )
        : null}
    </>
  );
}

function Met(
  { fact }: {
    readonly fact: ReturnType<typeof factsOf<"first-meeting">>[number];
  },
) {
  const { archived, open } = usePerson();
  const { introducedByPersonId, notes, placeText } = fact.value;
  const introducer = fact.selectedOptions?.find(({ id }) =>
    id === introducedByPersonId
  )?.name;
  const words = [placeText, notes].filter(Boolean).join(". ").replace(
    /([.!?])\. /gu,
    "$1 ",
  );
  const edit = () =>
    open({ id: fact.id, is: "fact", section: "first-meeting" });
  return (
    <>
      {words
        ? archived ? <LongText>{words}</LongText> : (
          <button
            aria-haspopup="dialog"
            className="person-met"
            onClick={edit}
            type="button"
          >
            <span>{words}</span>
          </button>
        )
        : null}
      {introducedByPersonId
        ? (
          <p className="person-introduced small quiet">
            Introduced by{" "}
            <a href={`/app/people/${introducedByPersonId}`}>
              {introducer ?? "somebody"}
            </a>
            {words || archived ? null : (
              <button
                aria-haspopup="dialog"
                aria-label="Edit how you met"
                className="add-more"
                onClick={edit}
                type="button"
              >
                Edit
              </button>
            )}
          </p>
        )
        : null}
    </>
  );
}

/** What to start with for somebody nothing is written about yet. */
function FirstFacts() {
  const { firstName, open, rail } = usePerson();
  const start = (icon: string, label: string, dialog: PersonDialog) => (
    <li key={label}>
      <button
        aria-haspopup="dialog"
        className="add-more"
        onClick={() =>
          open(dialog)}
        type="button"
      >
        <Icon path={icon} />
        {label}
      </button>
    </li>
  );
  const on = (part: Part) => rail[part].status === "ready";
  return (
    <section aria-labelledby="person-start">
      <h2 id="person-start">What do you know about {firstName}?</h2>
      <ul>
        {on("contact-methods")
          ? start(callIcon, "A phone number or email", {
            is: "fact",
            section: "contact-methods",
          })
          : null}
        {start(cakeIcon, "Their birthday", { is: "date" })}
        {on("first-meeting")
          ? start(coffeeIcon, "How you met", {
            is: "fact",
            section: "first-meeting",
          })
          : null}
        {on("relationships")
          ? start(peopleIcon, "Who they belong to", { is: "relationship" })
          : null}
      </ul>
    </section>
  );
}

/** The tags, and the one button for everything that can be added. */
function Tags() {
  const { archived, person, rail } = usePerson();
  const isMissing = rail.tags.status === "unavailable";
  const [record] = rail.tags.status === "ready"
    ? factsOf(rail.tags.value.records, "tags")
    : [];
  const names = [...record?.selectedOptions ?? [], ...person.tags];
  const tags = (record?.value.tagIds ?? [])
    .map((id) => ({
      id,
      name: names.find((option) => option.id === id)?.name ?? "",
    }))
    .filter(({ name }) => name)
    .sort((left, right) => left.name.localeCompare(right.name));
  if (archived && tags.length === 0 && !isMissing) return null;
  return (
    <section aria-label="Tags" className="person-tags">
      {isMissing ? <Missing parts={["tags"]} /> : null}
      {tags.map(({ id, name }) => (
        <a className="tag" href={`/app/people?tag=${id}`} key={id}>{name}</a>
      ))}
      {archived ? null : <AddDetail />}
    </section>
  );
}

export function AddDetail() {
  const { open, person, rail } = usePerson();
  // What did not load cannot be added to: it may be there already.
  const on = (part: Part) => rail[part].status === "ready";
  const fact = (section: ProfileFactSectionId, icon: string, name: string) =>
    on(section) && {
      icon,
      name,
      onSelect: () => open({ is: "fact", section }),
    };
  const has = (section: ProfileFactSectionId) => {
    const answer = rail[section];
    return answer.status === "ready" && answer.value.records.length > 0;
  };
  return (
    <Actions
      align="start"
      className="add-more"
      id="person-add"
      label="Add a detail"
      of={[
        fact("contact-methods", callIcon, "Phone, email, or profile"),
        fact("addresses", pinIcon, "Address"),
        on("important-dates") && {
          icon: cakeIcon,
          name: "Birthday or another date",
          onSelect: () => open({ is: "date" }),
        },
        on("relationships") && {
          icon: peopleIcon,
          name: "Family or friend",
          onSelect: () => open({ is: "relationship" }),
        },
        fact("work", workIcon, "Work"),
        !has("first-meeting") &&
        fact("first-meeting", coffeeIcon, "How you met"),
        !has("food-preferences") &&
        fact("food-preferences", foodIcon, "Food they like or avoid"),
        fact("pets", petIcon, "Pet"),
        fact("tags", tagIcon, "Tags"),
        !person.isDeceased && on("reminders") && {
          icon: clockIcon,
          line: true,
          name: "How often to be in touch",
          onSelect: () => open({ is: "rhythm" }),
        },
        sectionIsOn(person, "life-events") && {
          icon: starIcon,
          name: "Something big in their life",
          onSelect: () => open({ is: "life-event" }),
        },
        {
          icon: giftIcon,
          name: "Gift",
          onSelect: () => open({ is: "gift" }),
        },
        {
          icon: moneyIcon,
          name: "Money owed",
          onSelect: () => open({ is: "debt" }),
        },
        {
          icon: fileIcon,
          name: "Photo or document",
          onSelect: () => open({ is: "file" }),
        },
      ]}
    >
      <Icon path={addIcon} />
      Add a detail
    </Actions>
  );
}
