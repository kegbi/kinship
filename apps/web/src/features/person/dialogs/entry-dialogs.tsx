/**
 * Changing what was written down about one contact, or deleting it. Only
 * what the member changed is sent, so a call keeps the minute it was made at
 * when nobody touched its time.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  changeInteraction,
  deleteInteraction,
  deletePersonLifeEvent,
  type InteractionKind,
  type PersonTimelineItem,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { peopleWords } from "../../../lib/contacts.ts";
import { addIcon } from "../../../lib/icons.ts";
import { instantAt, wallClock } from "../../../lib/when.ts";
import { ChoicePicker, drawPerson } from "../../add/choice-picker.tsx";
import {
  type Choice,
  DRAFT_PROBLEMS,
  type PersonChoice,
} from "../../add/contact-draft.ts";
import { ChoiceChip, FormRow } from "../../add/form-row.tsx";
import { contactOptions, findOptions, findPeople } from "../../add/options.ts";
import { factsOf } from "../facts.ts";
import { usePerson, useWrite } from "../person-context.ts";
import { Check, textOf } from "./fields.tsx";
import { EVENT_GONE, LifeEventDialog } from "./life-event-dialog.tsx";
import { useRevision } from "./use-revision.ts";

/** What an entry is called in a sentence. */
const KINDS: Readonly<Record<PersonTimelineItem["kind"], string>> = {
  activity: "meeting",
  call: "call",
  conversation: "message",
  "life-event": "event",
  note: "note",
};

type Change = Readonly<Record<string, unknown>>;
type EntryOf = PersonTimelineItem & { readonly kind: InteractionKind };

const ids = (choices: readonly { readonly id: string }[]) =>
  choices.map(({ id }) => id);
const same = (left: readonly string[], right: readonly string[]) =>
  [...left].sort().join() === [...right].sort().join();

/** What deleting it takes away: a meeting goes for everybody who was there. */
function goneWords(item: PersonTimelineItem, personId: string): string {
  const others = (item.participants ?? []).filter(({ id }) => id !== personId);
  const theirs = others.length > 0
    ? `It goes from the history of ${
      peopleWords(others.map(({ name }) => name))
    } too. `
    : "";
  return `${theirs}This can’t be undone.`;
}

function useEntry(item: EntryOf) {
  const { close, member: { workspaceId }, personId } = usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const expectedUpdatedAt = useRevision(item);
  const word = KINDS[item.kind];
  return {
    form: {
      busy,
      onClose: () => close(),
      problem,
      remove: {
        detail: goneWords(item, personId),
        label: `Delete ${word}`,
        onRemove: () =>
          void write(
            () =>
              deleteInteraction(
                item.kind,
                item.id,
                expectedUpdatedAt,
                workspaceId,
              ),
            { also: "history" },
          ).then((gone) => gone && close("history")),
        question: `Delete this ${word}?`,
      },
      title: `Edit ${word}`,
    },
    refuse,
    save: async (change: Change) => {
      if (Object.keys(change).length === 0) return close();
      const saved = await write(
        () =>
          changeInteraction(
            item.kind,
            item.id,
            { ...change, expectedUpdatedAt } as never,
            workspaceId,
          ),
        { also: "history" },
      );
      if (saved) close("history");
    },
  };
}

export function EntryDialog({ item }: { readonly item: PersonTimelineItem }) {
  switch (item.kind) {
    case "activity":
      return <MeetingDialog item={item as EntryOf} />;
    case "call":
      return <CallDialog item={item as EntryOf} />;
    case "conversation":
      return <MessagesDialog item={item as EntryOf} />;
    case "life-event":
      return <LifeEventDialog item={item} />;
    case "note":
      return <NoteDialog item={item as EntryOf} />;
  }
}

function When({ item }: { readonly item: EntryOf }) {
  const { effectiveTimezone: zone } = usePerson().member;
  return (
    <FormRow label="When">
      <input
        aria-label="Day and time"
        className="choice-field"
        defaultValue={wallClock(item.occurredAt, zone)}
        max={wallClock(new Date(), zone)}
        name="at"
        type="datetime-local"
      />
    </FormRow>
  );
}

/** The moment that was picked: "same" when it is the one it had. */
function readWhen(
  fields: FormData,
  item: EntryOf,
  zone: string,
): string | undefined {
  const text = textOf(fields, "at");
  if (text === wallClock(item.occurredAt, zone)) return "same";
  const at = instantAt(text, zone);
  return at && Date.parse(at) <= Date.now() ? at : undefined;
}

/** What a text became: a change, nothing, or cleared. */
function textChange(
  name: string,
  before: string | undefined,
  now: string,
): Change {
  return now === (before ?? "").trim() ? {} : { [name]: now || null };
}

function Words(
  { label, text }: {
    readonly label: string;
    readonly text: string | undefined;
  },
) {
  return (
    <textarea
      aria-label={label}
      className="contact-words"
      defaultValue={text}
      maxLength={10_000}
      name="words"
    />
  );
}

function NoteDialog({ item }: { readonly item: EntryOf }) {
  const { form, refuse, save } = useEntry(item);
  return (
    <FormDialog
      {...form}
      onSave={(fields) => {
        const words = textOf(fields, "words");
        if (!words) return refuse(DRAFT_PROBLEMS.words);
        const pinned = fields.has("pinned");
        void save({
          ...(words === item.excerpt?.trim() ? {} : { body: words }),
          ...(pinned === Boolean(item.isFavorited)
            ? {}
            : { isFavorited: pinned }),
        });
      }}
    >
      <Words label="Note" text={item.excerpt} />
      <Check defaultChecked={item.isFavorited ?? false} name="pinned">
        Pin it to Good to know
      </Check>
    </FormDialog>
  );
}

function CallDialog({ item }: { readonly item: EntryOf }) {
  const { member } = usePerson();
  const { form, refuse, save } = useEntry(item);
  const [fromThem, setFromThem] = useState(item.contactWasCaller ?? false);
  const before = item.emotions ?? [];
  const [feelings, setFeelings] = useState<readonly Choice[]>(before);
  return (
    <FormDialog
      {...form}
      dirty={fromThem !== (item.contactWasCaller ?? false) ||
        feelings !== before}
      onSave={(fields) => {
        const at = readWhen(fields, item, member.effectiveTimezone);
        if (!at) return refuse(DRAFT_PROBLEMS.when);
        void save({
          ...(at === "same" ? {} : { calledAt: at }),
          ...textChange("content", item.excerpt, textOf(fields, "words")),
          ...(fromThem === (item.contactWasCaller ?? false)
            ? {}
            : { contactWasCaller: fromThem }),
          ...(same(ids(feelings), ids(before))
            ? {}
            : { emotionIds: ids(feelings) }),
        });
      }}
    >
      <FormRow label="Who">
        <ChoiceChip on={!fromThem} onChoose={() => setFromThem(false)}>
          I called
        </ChoiceChip>
        <ChoiceChip on={fromThem} onChoose={() => setFromThem(true)}>
          They called
        </ChoiceChip>
      </FormRow>
      <When item={item} />
      <Words label="What you talked about" text={item.excerpt} />
      <Feelings chosen={feelings} onChange={setFeelings} />
    </FormDialog>
  );
}

function Feelings(
  { chosen, onChange }: {
    readonly chosen: readonly Choice[];
    readonly onChange: (feelings: readonly Choice[]) => void;
  },
) {
  const { member } = usePerson();
  return (
    <ChoicePicker
      addLabel="Feeling"
      chosen={chosen}
      emptyText="No feeling by that name."
      find={findOptions(member, "feelings")}
      limit={20}
      onChange={onChange}
    />
  );
}

/** Who was there, in the colours the page knows them by. */
function useParticipants(item: EntryOf): readonly PersonChoice[] {
  const { person, rail } = usePerson();
  const family = rail.relationships.status === "ready"
    ? rail.relationships.value.list.relationships
    : [];
  return (item.participants ?? []).map((one) => {
    const avatar = one.id === person.id
      ? person.avatar
      : family.find(({ display }) => display.personId === one.id)?.display
        .avatar;
    return avatar ? { ...one, avatar } : one;
  });
}

function MeetingDialog({ item }: { readonly item: EntryOf }) {
  const { member } = usePerson();
  const participants = useParticipants(item);
  const { form, refuse, save } = useEntry(item);
  const [start] = useState(() => ({
    category: item.activityTypeId
      ? [{ id: item.activityTypeId, name: item.activityType ?? "" }]
      : [],
    feelings: item.emotions ?? [],
    people: participants,
  }));
  const [people, setPeople] = useState<readonly PersonChoice[]>(start.people);
  const [category, setCategory] = useState<readonly Choice[]>(start.category);
  const [feelings, setFeelings] = useState<readonly Choice[]>(start.feelings);
  return (
    <FormDialog
      {...form}
      dirty={people !== start.people || category !== start.category ||
        feelings !== start.feelings}
      onSave={(fields) => {
        const summary = textOf(fields, "title");
        const at = readWhen(fields, item, member.effectiveTimezone);
        if (people.length === 0) return refuse(DRAFT_PROBLEMS.people);
        if (!at) return refuse(DRAFT_PROBLEMS.when);
        if (!summary) return refuse("Write what it was.");
        void save({
          ...(at === "same" ? {} : { happenedAt: at }),
          ...(summary === item.title?.trim() ? {} : { summary }),
          ...textChange("description", item.excerpt, textOf(fields, "words")),
          ...(same(ids(people), ids(start.people))
            ? {}
            : { participantIds: ids(people) }),
          ...(category[0]?.id === item.activityTypeId
            ? {}
            : { activityTypeId: category[0]?.id ?? null }),
          ...(same(ids(feelings), ids(start.feelings))
            ? {}
            : { emotionIds: ids(feelings) }),
        });
      }}
    >
      <label>
        What was it?
        <input defaultValue={item.title} maxLength={500} name="title" />
      </label>
      <FormRow label="With">
        <ChoicePicker
          addLabel="Add someone"
          chosen={people}
          draw={drawPerson}
          emptyText="Nobody by that name."
          find={findPeople(member)}
          limit={50}
          onChange={setPeople}
        />
      </FormRow>
      <When item={item} />
      <Words label="More about it" text={item.excerpt} />
      <div className="contact-extras">
        <Feelings chosen={feelings} onChange={setFeelings} />
        <ChoicePicker
          addLabel="Category"
          chosen={category}
          emptyText="No category by that name."
          find={findOptions(member, "categories")}
          limit={1}
          onChange={setCategory}
        />
      </div>
    </FormDialog>
  );
}

interface Line {
  readonly content: string;
  readonly fromThem: boolean;
  readonly key: number;
  readonly writtenAt?: string;
}

/** What a talk can be sent with: a channel, or one address of theirs on it. */
function useSentWith(item: EntryOf) {
  const { member: { workspaceId }, rail } = usePerson();
  const [channels, setChannels] = useState<readonly Choice[]>([]);
  useEffect(() => {
    let live = true;
    void contactOptions(workspaceId).then((options) => {
      if (live) setChannels(options?.channels ?? []);
    });
    return () => {
      live = false;
    };
  }, [workspaceId]);
  const methods = rail["contact-methods"];
  const addresses = methods.status === "ready"
    ? factsOf(methods.value.records, "contact-methods")
    : [];
  const choices = channels.flatMap(({ id, name }): readonly Choice[] => [
    { id, name },
    ...addresses.filter(({ value }) => value.typeId === id)
      .map((address) => ({
        id: `${id} ${address.id}`,
        name: `${name}: ${address.value.value}`,
      })),
  ]);
  const { channelType, channelTypeId, contactMethod, contactMethodId } = item;
  const now = [channelTypeId, contactMethodId].filter(Boolean).join(" ");
  if (now && !choices.some(({ id }) => id === now)) {
    // It may be one that is offered no more; what was written down stays.
    const name = [channelType, contactMethod].filter(Boolean).join(": ");
    choices.unshift({ id: now, name });
  }
  return { choices, now };
}

/** A talk: every message in it, who wrote it, and what it was sent with. */
function MessagesDialog({ item }: { readonly item: EntryOf }) {
  const { firstName, member } = usePerson();
  const { form, refuse, save } = useEntry(item);
  const sentWith = useSentWith(item);
  const [start] = useState<readonly Line[]>(() =>
    (item.messages ?? []).map(({ content, direction, writtenAt }, key) => ({
      content,
      fromThem: direction === "inbound",
      key,
      writtenAt,
    }))
  );
  const [lines, setLines] = useState(start);
  // A message just added is written next; one removed took the focus along.
  const adder = useRef<HTMLButtonElement>(null);
  const newest = useRef<HTMLTextAreaElement>(null);
  const next = useRef<typeof adder | typeof newest>(undefined);
  useLayoutEffect(() => {
    next.current?.current?.focus();
    next.current = undefined;
  }, [lines]);
  const change = (key: number, patch: Partial<Line>) =>
    setLines((all) =>
      all.map((line) => line.key === key ? { ...line, ...patch } : line)
    );

  const submit = (fields: FormData) => {
    const at = readWhen(fields, item, member.effectiveTimezone);
    if (!at) return refuse(DRAFT_PROBLEMS.when);
    const moved = at === "same"
      ? 0
      : Date.parse(at) - Date.parse(item.occurredAt);
    const kept = lines.filter(({ content }) => content.trim());
    const title = textOf(fields, "title");
    if (kept.length === 0 && !title) return refuse(DRAFT_PROBLEMS.words);
    const channel = textOf(fields, "channel");
    const [channelTypeId, contactMethodId = null] = channel.split(" ");
    // They are kept in the order of their times, so each is written at least
    // a moment after the one above it.
    let last = -Infinity;
    const messages = kept.map(({ content, fromThem, writtenAt }) => {
      const own = Date.parse(writtenAt ?? item.occurredAt) + moved;
      last = Math.max(own, last + 1);
      return {
        content: content.trim(),
        direction: fromThem ? "inbound" : "outbound",
        writtenAt: new Date(last).toISOString(),
      };
    });
    void save({
      ...(at === "same" ? {} : { happenedAt: at }),
      ...textChange("title", item.title, title),
      ...(channel && channel !== sentWith.now
        ? { channelTypeId, contactMethodId }
        : {}),
      ...(lines === start && !moved ? {} : { messages }),
    });
  };

  return (
    <FormDialog {...form} dirty={lines !== start} onSave={submit}>
      <label>
        What was it about?
        <input defaultValue={item.title} maxLength={500} name="title" />
      </label>
      <When item={item} />
      {sentWith.choices.length > 0
        ? (
          <FormRow label="Sent with">
            <select
              aria-label="Sent with"
              className="chip"
              defaultValue={sentWith.now}
              key={sentWith.choices.length}
              name="channel"
            >
              {sentWith.now ? null : <option value="">Not said</option>}
              {sentWith.choices.map(({ id, name }) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </FormRow>
        )
        : null}
      <ul className="messages">
        {lines.map(({ content, fromThem, key }, index) => (
          <li key={key}>
            <select
              aria-label={`Who wrote message ${index + 1}`}
              className="chip"
              onChange={(event) =>
                change(key, { fromThem: event.target.value === "them" })}
              value={fromThem ? "them" : "me"}
            >
              <option value="me">You wrote</option>
              <option value="them">{firstName} wrote</option>
            </select>
            <button
              aria-label={`Remove message ${index + 1}`}
              className="add-more"
              onClick={() => {
                next.current = adder;
                setLines(lines.filter((line) => line.key !== key));
              }}
              type="button"
            >
              Remove
            </button>
            <textarea
              aria-label={`Message ${index + 1}`}
              maxLength={10_000}
              onChange={(event) => change(key, { content: event.target.value })}
              ref={index === lines.length - 1 ? newest : null}
              rows={2}
              value={content}
            />
          </li>
        ))}
      </ul>
      {lines.length < 50
        ? (
          <div>
            <button
              className="add-more"
              onClick={() => {
                next.current = newest;
                setLines([...lines, {
                  content: "",
                  fromThem: !(lines.at(-1)?.fromThem ?? true),
                  key: Math.max(-1, ...lines.map(({ key }) => key)) + 1,
                }]);
              }}
              ref={adder}
              type="button"
            >
              <Icon path={addIcon} />
              Message
            </button>
          </div>
        )
        : null}
    </FormDialog>
  );
}

/** Deletes an entry right from its row, after one question. */
export function RemoveEntry({ item }: { readonly item: PersonTimelineItem }) {
  const { close, member: { workspaceId }, personId } = usePerson();
  const { busy, problem, write } = useWrite();
  const expectedUpdatedAt = useRevision(item);
  const word = KINDS[item.kind];
  const remove = async () => {
    const gone = await write<unknown>(
      () =>
        item.kind === "life-event"
          ? deletePersonLifeEvent(
            personId,
            item.id,
            { expectedUpdatedAt },
            workspaceId,
          )
          : deleteInteraction(
            item.kind,
            item.id,
            expectedUpdatedAt,
            workspaceId,
          ),
      { also: "history" },
    );
    if (gone) close("history");
  };
  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel={`Delete ${word}`}
      onCancel={() => close()}
      onConfirm={() => void remove()}
      open
      problem={problem}
      title={`Delete this ${word}?`}
    >
      {item.kind === "life-event" ? EVENT_GONE : goneWords(item, personId)}
    </ConfirmDialog>
  );
}
