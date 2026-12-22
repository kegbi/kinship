/**
 * Everything that happened with a person, newest first, and the field above
 * it where the next thing is written down.
 */

import { useState } from "react";
import {
  changeInteraction,
  type PersonTimelineItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Actions } from "@/components/ui/actions.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { LongText } from "@/components/ui/long-text.tsx";
import { OnDemandMenu } from "@/components/ui/on-demand-menu.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { LoadMore, settle, toast } from "../../islands/core/index.ts";
import { useOnDemand } from "../../islands/core/on-demand.ts";
import {
  CONTACT_ICONS,
  entryOfTimeline,
  entryWords,
} from "../../lib/contacts.ts";
import {
  chevronDownIcon,
  noteIcon,
  starIcon,
  trashIcon,
} from "../../lib/icons.ts";
import { sentence } from "../../lib/when.ts";
import { CONTACT_KINDS, KIND_ICONS, KIND_NAMES } from "../add/kinds.ts";
import type { ContactKind } from "../add/openers.ts";
import {
  HISTORY_FILTERS,
  type HistoryDate,
  type HistoryFilter,
  historyGroups,
} from "./history.ts";
import { problemWords, sectionIsOn, usePerson } from "./person-context.ts";
import type { History } from "./use-history.ts";

const loadComposer = async () => (await import("./composer.tsx")).Composer;
const loadFilterMenu = async () =>
  (await import("./filter-menu.tsx")).FilterMenu;

/** The module of the workspace that shows each kind. */
const KIND_SECTIONS: Readonly<Record<Exclude<HistoryFilter, "all">, string>> = {
  activity: "activities",
  call: "calls",
  conversation: "conversations",
  "life-event": "life-events",
  note: "notes",
};

const NOTHING: Readonly<Record<Exclude<HistoryFilter, "all">, string>> = {
  activity: "No meetings yet.",
  call: "No calls yet.",
  conversation: "No messages yet.",
  "life-event": "No life events yet.",
  note: "No notes yet.",
};

/** What an entry is, for whoever does not see its picture. */
const SAID = { ...KIND_NAMES, "life-event": "Life event" };

export function HistoryList({ history }: { readonly history: History }) {
  const { archived, firstName, member, person, today } = usePerson();
  const [writing, setWriting] = useState<ContactKind | undefined>();
  const [Composer, askForComposer] = useOnDemand(loadComposer);
  const write = (kind: ContactKind | undefined) => {
    askForComposer();
    setWriting(kind);
  };
  const kinds = CONTACT_KINDS.filter((kind) =>
    sectionIsOn(person, KIND_SECTIONS[kind])
  );
  const filters = HISTORY_FILTERS.filter(({ filter }) =>
    filter === "all" || sectionIsOn(person, KIND_SECTIONS[filter])
  );
  const { filter } = history;
  const groups = historyGroups(history.items, member, today);
  return (
    <section aria-labelledby="person-history" className="section">
      <div className="section-head">
        <h2 id="person-history" tabIndex={-1}>History</h2>
        <Filter filters={filters} history={history} />
      </div>
      {archived || kinds.length === 0
        ? null
        : writing && Composer
        ? <Composer kind={writing} onClose={() => setWriting(undefined)} />
        : (
          <div className="composer" data-composer="">
            <button
              className="composer-prompt"
              onClick={() => write(kinds[0])}
              type="button"
            >
              What happened with {firstName}?
            </button>
            <div className="choices">
              {kinds.map((kind) => (
                <button
                  className="chip"
                  key={kind}
                  onClick={() => write(kind)}
                  type="button"
                >
                  <Icon path={KIND_ICONS[kind]} />
                  {KIND_NAMES[kind]}
                </button>
              ))}
            </div>
          </div>
        )}
      <div id="person-history-list">
        {groups.map(({ heading, rows }, index) => (
          <section aria-label={heading} key={`${heading}-${index}`}>
            <h3 className="entry-month">{heading}</h3>
            <ul>
              {rows.map(({ date, item }) => (
                <Entry date={date} item={item} key={item.id} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {history.is === "loading" && groups.length === 0
        ? (
          <div className="person-wait">
            <Loading lines={4} />
          </div>
        )
        : null}
      {history.is === "failed"
        ? (
          <Failed onRetry={() => void history.refresh()}>
            The history didn’t load.
          </Failed>
        )
        : null}
      {history.is === "ready" && groups.length === 0
        ? (
          <p className="quiet person-wait">
            {filter === "all"
              ? `Nothing yet. What you write down becomes your history with ${firstName}.`
              : NOTHING[filter]}
          </p>
        )
        : null}
      <LoadMore
        controls="person-history-list"
        cursor={history.is === "ready" ? history.cursor : undefined}
        label="Show earlier"
        list="person-history"
        onLoad={history.more}
      />
    </section>
  );
}

/** What the history shows, one of a few. */
function Filter(
  { filters, history }: {
    readonly filters: typeof HISTORY_FILTERS;
    readonly history: History;
  },
) {
  const now = HISTORY_FILTERS.find(({ filter }) => filter === history.filter)!;
  return (
    <OnDemandMenu
      aria-label={`Show in the history: ${now.label}`}
      className="add-more"
      load={loadFilterMenu}
      menu={{
        filters,
        onChange: (filter) => history.choose(filter),
        value: now.filter,
      }}
      opens="menu"
    >
      {now.label}
      <Icon path={chevronDownIcon} />
    </OnDemandMenu>
  );
}

function Entry(
  { date, item }: {
    readonly date: HistoryDate;
    readonly item: PersonTimelineItem;
  },
) {
  const { archived, firstName, personId } = usePerson();
  const words = entryWords(entryOfTimeline(item), {
    id: personId,
    name: firstName,
  });
  // The address or number, where one was written down.
  const details = item.contactMethod
    ? [...words.details, item.contactMethod]
    : words.details;
  const name = words.title ?? words.text?.slice(0, 60) ?? "this";
  return (
    <li className="entry">
      <span className="entry-day" title={date.title}>
        {date.label}
      </span>
      <Icon path={CONTACT_ICONS[item.kind]} />
      <div className="entry-main">
        <span className="sr-only">{SAID[item.kind]}</span>
        {words.title
          ? (
            <p>
              <b>{words.title}</b>
              {item.isFavorited ? <Pinned /> : null}
              {details.length > 0
                ? <span className="entry-details">{details.join(" · ")}</span>
                : null}
            </p>
          )
          : null}
        {words.text ? <LongText>{words.text}</LongText> : null}
        {words.messages
          ? (
            <ul className="entry-messages">
              {words.messages.map((message, index) => (
                <li key={index}>
                  <span className="faint">{message.by}</span>
                  <LongText>{message.text}</LongText>
                </li>
              ))}
            </ul>
          )
          : null}
        {words.title ? null : (
          <p>
            {item.isFavorited ? <Pinned /> : null}
            <span className="entry-details">
              {sentence(details.join(" · "))}
            </span>
          </p>
        )}
      </div>
      {archived ? null : <EntryMenu item={item} name={name} />}
    </li>
  );
}

function Pinned() {
  return (
    <span className="entry-pinned" title="Pinned: also in Good to know">
      <Icon className="icon-filled" path={starIcon} />
      <span className="sr-only">Pinned</span>
    </span>
  );
}

function EntryMenu(
  { item, name }: { readonly item: PersonTimelineItem; readonly name: string },
) {
  const { history, member, open, refresh } = usePerson();
  const pin = async () => {
    const answer = await settle(() =>
      changeInteraction("note", item.id, {
        expectedUpdatedAt: item.updatedAt ?? item.occurredAt,
        isFavorited: !item.isFavorited,
      }, member.workspaceId)
    );
    if (!answer.data) toast(problemWords(answer.problem), "error");
    await Promise.all([refresh(), history.refresh()]);
  };
  return (
    <Actions
      label={`More for ${name}`}
      of={[
        {
          icon: noteIcon,
          name: "Edit",
          onSelect: () => open({ is: "entry", item }),
        },
        item.kind === "note" && {
          icon: starIcon,
          name: item.isFavorited ? "Unpin" : "Pin to Good to know",
          onSelect: () => void pin(),
        },
        {
          icon: trashIcon,
          name: "Delete",
          onSelect: () => open({ is: "remove-entry", item }),
          tone: "danger",
        },
      ]}
    />
  );
}
