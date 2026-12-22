/**
 * What the history says about each kind of event: who did what to whom, the
 * way a person would tell it. The same table names the kinds in the filter, so
 * whatever can be read can also be looked for.
 *
 * An event carries identifiers and a few words of detail. Names come with it
 * (`people`, `person`, `relationshipType`) or from the list of members; what
 * has no name is "someone", never an identifier.
 */

import type { AuditEvent } from "../../../../../packages/contracts/generated/auth-client.ts";
import { CONTACT_ICONS } from "../../lib/contacts.ts";
import {
  archiveIcon,
  bellIcon,
  bookIcon,
  cakeIcon,
  callIcon,
  clockIcon,
  fileIcon,
  flagIcon,
  giftIcon,
  imageIcon,
  keyIcon,
  linkIcon,
  moneyIcon,
  noteIcon,
  peopleIcon,
  personIcon,
  settingsIcon,
  shieldIcon,
  signOutIcon,
  starIcon,
  tasksIcon,
  trashIcon,
} from "../../lib/icons.ts";
import { sentence } from "../../lib/when.ts";
import { LIST_SECTIONS } from "../settings/personalization/sections.ts";

/** Somebody by name; with an identifier, they have a page of their own. */
export interface Named {
  readonly id?: string | undefined;
  readonly name: string;
}

/** A piece of a sentence: words, or somebody. */
export type Piece = Named | string;

export interface MemberNames {
  /** Everyone in the workspace by member ID, once they have been read. */
  readonly all?: ReadonlyMap<string, string> | undefined;
  /** The member who is reading. */
  readonly self: string;
}

const FORMER = "a former member";
const SOMEONE = "someone";
const YOU = "you";

/** What a name reads as when the API had none to give. */
const PLACEHOLDER = /^Workspace member /;

function say(
  words: TemplateStringsArray,
  ...pieces: readonly (Piece | readonly Piece[])[]
): readonly Piece[] {
  return words.flatMap((text, index) => [text, pieces[index] ?? ""].flat())
    .filter((piece) => piece !== "");
}

/** "Jane Doe", "Jane Doe and John Doe", "Jane Doe, John Doe, and someone". */
function listed(pieces: readonly Piece[]): readonly Piece[] {
  return pieces.flatMap((piece, index) => {
    if (index === 0) return [piece];
    const last = index === pieces.length - 1;
    const comma = pieces.length > 2 ? "," : "";
    return [last ? `${comma} and ` : ", ", piece];
  });
}

function detail(event: AuditEvent, key: string): unknown {
  return (event.details as Readonly<Record<string, unknown>>)[key];
}

function personOf(event: AuditEvent): Piece {
  return event.person && event.person.name !== "Deleted person"
    ? event.person
    : SOMEONE;
}

/** The person an identifier of the event means. */
function personBy(event: AuditEvent, key: string): Piece {
  const id = detail(event, key);
  return event.people?.find((person) => person.id === id) ??
    (event.person?.id === id ? personOf(event) : SOMEONE);
}

/** Everyone a note or a contact was about; the deleted are only counted. */
function peopleOf(event: AuditEvent): readonly Piece[] {
  const people = event.people ?? [];
  if (people.length === 0) return [personOf(event)];
  const ids = detail(event, "participantIds");
  const gone = Array.isArray(ids) ? ids.length - people.length : 0;
  return listed([
    ...people,
    ...(gone > 0 ? [gone === 1 ? SOMEONE : `${gone} others`] : []),
  ]);
}

function memberName(id: string | undefined, names: MemberNames): string {
  if (id === undefined || !names.all) return SOMEONE;
  return names.all.get(id) ?? FORMER;
}

/** Who did it, as the middle of a sentence has them. */
function actorOf({ actor }: AuditEvent, names: MemberNames): string {
  if (actor.id !== undefined && actor.id === names.self) return YOU;
  if (actor.id === undefined && actor.name === "System") return "Kinship";
  return PLACEHOLDER.test(actor.name)
    ? memberName(actor.id, names)
    : actor.name;
}

/** Whether an event is about a member the API did not name. */
export function needsMembers(event: AuditEvent, self: string): boolean {
  return event.action === "workspace.member-updated" ||
    PLACEHOLDER.test(event.actor.name) && event.actor.id !== self;
}

/** What a sentence is made of. */
interface Told {
  readonly event: AuditEvent;
  readonly names: MemberNames;
  /** Whose it is: "your", "Jane Doe’s". */
  readonly their: string;
  /** The person the event is kept with. */
  readonly person: Piece;
  /** Who did it, at the start of the sentence. */
  readonly who: string;
  readonly you: boolean;
}

type Tell = (told: Told) => readonly Piece[];
type Kind = readonly [label: string, icon: string, tell: Tell];

/** The verb of an event whose details say which of a few things was done. */
function verb(
  { event }: Told,
  verbs: Readonly<Record<string, string>>,
  otherwise: string,
): string {
  return verbs[String(detail(event, "action"))] ?? otherwise;
}

const CHANGE = { create: "added", delete: "removed", update: "changed" };

const FACTS: Readonly<Record<string, string>> = {
  addresses: "address",
  "contact-methods": "contact details",
  "food-preferences": "food likes and dislikes",
  pets: "pet",
  tags: "tags",
  work: "work",
};

const CONTACTS: Readonly<Record<string, string>> = {
  activity: "a meeting with",
  call: "a call with",
  conversation: "messages with",
  note: "a note about",
};

const ROLES: Readonly<Record<string, string>> = {
  admin: "an admin",
  member: "a member",
  owner: "an owner",
};

/** "a call with John Doe": the contact an event is about. */
function contact({ event }: Told): readonly Piece[] {
  const words = CONTACTS[String(detail(event, "kind"))] ?? "contact with";
  return say`${words} ${peopleOf(event)}`;
}

const logged: Tell = (told) =>
  say`${told.who} ${
    detail(told.event, "kind") === "note" ? "wrote" : "logged"
  } ${contact(told)}`;

/** "partner", but "BFF": how a relationship reads inside a sentence. */
function relationship({ relationshipType: type }: AuditEvent): string {
  if (!type) return "";
  return /^.\p{Lu}/u.test(type)
    ? type
    : type.charAt(0).toLocaleLowerCase() + type.slice(1);
}

/** "Jane Doe as John Doe’s partner": what the second is to the first. */
function relation(event: AuditEvent): readonly Piece[] {
  const type = relationship(event);
  const from = personBy(event, "fromPersonId");
  const to = personBy(event, "toPersonId");
  return type
    ? say`${to} as ${from}’s ${type}`
    : say`a relationship between ${from} and ${to}`;
}

/** An event about the person it is kept with, told with one verb phrase. */
const about = (before: string, after = ""): Tell => ({ person, who }) =>
  say`${who} ${before} ${person}${after}`;

/** Something kept with a person: what was done to it is in the details. */
const kept = (what: string): Tell => (told) =>
  say`${told.who} ${
    verb(
      told,
      { charged: "added", created: "added", deleted: "deleted" },
      "changed",
    )
  } ${what} ${told.person}`;

/** An event that is about nobody in particular. */
const did = (words: string): Tell => ({ who }) => say`${who} ${words}`;

const KINDS: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  People: {
    "people.person-created": ["People added", personIcon, about("added")],
    "people.person-updated": [
      "Names and details",
      personIcon,
      about("changed", "’s name or details"),
    ],
    "people.person-profile-fact-updated": [
      "Contact details, work, and tags",
      personIcon,
      (told) => {
        const { event, person, who, you } = told;
        const saved = verb(told, { delete: "removed" }, "saved");
        const section = String(detail(event, "section"));
        return section === "first-meeting"
          ? say`${who} ${saved} how ${you ? "you" : "they"} met ${person}`
          : say`${who} ${saved} ${person}’s ${FACTS[section] ?? "details"}`;
      },
    ],
    "people.person-date-updated": [
      "Dates",
      cakeIcon,
      (told) =>
        say`${told.who} ${
          verb(told, CHANGE, "changed")
        } a date of ${told.person}`,
    ],
    "relationships.relationship-changed": [
      "Relationships",
      peopleIcon,
      (told) => {
        const { event, who } = told;
        return detail(event, "action") === "update"
          ? say`${who} changed how ${personBy(event, "fromPersonId")} and ${
            personBy(event, "toPersonId")
          } are related`
          : say`${who} ${verb(told, CHANGE, "changed")} ${relation(event)}`;
      },
    ],
    "people.avatar-updated": [
      "Pictures changed",
      imageIcon,
      about("changed", "’s picture"),
    ],
    "people.avatar-removed": [
      "Pictures removed",
      imageIcon,
      about("removed", "’s picture"),
    ],
    "people.person-starred": ["Stars given", starIcon, about("starred")],
    "people.person-unstarred": [
      "Stars taken off",
      starIcon,
      about("took the star off"),
    ],
    "people.person-archived": [
      "People archived",
      archiveIcon,
      about("archived"),
    ],
    "people.person-restored": [
      "People restored",
      archiveIcon,
      about("restored"),
    ],
    "people.person-merged": [
      "People merged",
      peopleIcon,
      about("merged someone into"),
    ],
    "people.duplicate-dismissed": [
      "People kept apart",
      peopleIcon,
      ({ person, who }) =>
        say`${who} said ${person} and someone else are not the same person`,
    ],
    "people.person-deleted": [
      "People deleted",
      trashIcon,
      // Their page is gone, so the name is only a name.
      ({ person, who }) =>
        say`${who} deleted ${
          typeof person === "string" ? person : person.name
        }`,
    ],
  },
  "Contact and journal": {
    "interactions.interaction-or-note-created": [
      "Notes and meetings",
      noteIcon,
      logged,
    ],
    "interactions.communication-created": [
      "Calls and messages",
      callIcon,
      logged,
    ],
    "interactions.interaction-changed": [
      "Notes and contact changed later",
      noteIcon,
      (told) =>
        say`${told.who} ${verb(told, { delete: "deleted" }, "edited")} ${
          contact(told)
        }`,
    ],
    "journal.life-event-created": [
      "Life events added",
      starIcon,
      about("added a life event for"),
    ],
    "journal.life-event-updated": [
      "Life events edited",
      starIcon,
      about("edited a life event of"),
    ],
    "journal.life-event-deleted": [
      "Life events deleted",
      starIcon,
      about("deleted a life event of"),
    ],
    "journal.item-created": [
      "Journal entries written",
      bookIcon,
      did("wrote in the journal"),
    ],
    "journal.item-updated": [
      "Journal entries edited",
      bookIcon,
      did("edited a journal entry"),
    ],
    "journal.item-deleted": [
      "Journal entries deleted",
      bookIcon,
      did("deleted a journal entry"),
    ],
  },
  "Tasks and reminders": {
    "planning.task-created-or-state-changed": [
      "Tasks",
      tasksIcon,
      (told) => {
        const { event, person, who } = told;
        const done = detail(event, "status") === "cancelled"
          ? "cancelled a task"
          : verb(told, {
            completed: "finished a task",
            created: "added a task",
            deleted: "deleted a task",
            reopened: "reopened a task",
          }, "edited a task");
        return say`${who} ${done}${event.person ? say` for ${person}` : ""}`;
      },
    ],
    "planning.reminder-created": [
      "Reminders added",
      bellIcon,
      did("added a reminder"),
    ],
    "planning.reminder-edited": [
      "Reminders edited",
      bellIcon,
      did("edited a reminder"),
    ],
    "planning.reminder-disabled": [
      "Reminders turned off",
      bellIcon,
      did("turned off a reminder"),
    ],
    "planning.reminder-deleted": [
      "Reminders deleted",
      bellIcon,
      did("deleted a reminder"),
    ],
    "planning.reminder-generated": [
      "Reminder dates",
      bellIcon,
      did("set when a reminder comes"),
    ],
    "planning.reminder-acknowledged": [
      "Reminders dismissed",
      bellIcon,
      did("dismissed a reminder"),
    ],
    "planning.reminder-delivered": [
      "Reminders sent",
      bellIcon,
      about("sent a reminder about"),
    ],
    "planning.reminder-failed": [
      "Reminders that failed",
      bellIcon,
      about("could not send a reminder about"),
    ],
    "planning.reminder-cadence-created": [
      "Keeping in touch turned on",
      clockIcon,
      about("set how often to be in touch with"),
    ],
    "planning.reminder-cadence-deleted": [
      "Keeping in touch turned off",
      clockIcon,
      about("stopped the reminders to be in touch with"),
    ],
    "reminder.sent": [
      "Reminders sent by Monica",
      bellIcon,
      ({ person }) => say`Monica sent a reminder about ${person}`,
    ],
  },
  "Gifts, debts, and files": {
    "gifts.gift-created-or-state-changed": [
      "Gifts",
      giftIcon,
      kept("a gift for"),
    ],
    "gifts.debt-created-or-state-changed": [
      "Debts",
      moneyIcon,
      kept("a debt with"),
    ],
    "gifts.recurring-debt-created-or-state-changed": [
      "Repeating debts",
      moneyIcon,
      kept("a repeating debt with"),
    ],
    "files.file-uploaded": ["Files added", fileIcon, about("added a file for")],
    "files.file-read": ["Files opened", fileIcon, about("opened a file of")],
    "files.file-removed": [
      "Files deleted",
      fileIcon,
      about("deleted a file of"),
    ],
  },
  "Import and export": {
    "import.started": ["Imports started", fileIcon, did("started an import")],
    "import.validated": [
      "Imports checked",
      fileIcon,
      did("looked at what a file would bring in"),
    ],
    "import.committed": [
      "Imports finished",
      fileIcon,
      did("imported a file"),
    ],
    "export.requested": [
      "Exports asked for",
      fileIcon,
      did("asked for an export"),
    ],
    "export.completed": [
      "Exports finished",
      fileIcon,
      () => say`An export was finished`,
    ],
    "export.downloaded": [
      "Downloads",
      fileIcon,
      ({ event, person, who }) =>
        event.person
          ? say`${who} downloaded ${person}’s vCard`
          : say`${who} downloaded an export`,
    ],
  },
  "Workspace and members": {
    "workspace.created": [
      "Workspace created",
      flagIcon,
      did("created this workspace"),
    ],
    "workspace.configuration-changed": [
      "Workspace settings",
      settingsIcon,
      did("changed the settings of this workspace"),
    ],
    "workspace-personalization-updated": [
      "Lists",
      settingsIcon,
      (told) => {
        const section = detail(told.event, "section");
        const list = LIST_SECTIONS.find(({ id }) => id === section);
        const done = verb(told, {
          create: "added to",
          delete: "removed something from",
        }, "changed");
        return list
          ? say`${told.who} ${done} the list “${list.label}”`
          : say`${told.who} changed a list of this workspace`;
      },
    ],
    "workspace.reset": [
      "Workspace emptied",
      trashIcon,
      did("deleted everything in this workspace"),
    ],
    "workspace.member-joined": [
      "Members who joined",
      peopleIcon,
      did("joined this workspace"),
    ],
    "workspace.member-updated": [
      "Members changed",
      peopleIcon,
      ({ event, names, who }) => {
        const { id } = event.subject;
        const member = id === names.self ? "you" : memberName(id, names);
        if (detail(event, "status") === "suspended") {
          return say`${who} suspended ${member}`;
        }
        const role = ROLES[String(detail(event, "role"))];
        return role
          ? say`${who} made ${member} ${role}`
          : say`${who} changed what ${member} may do`;
      },
    ],
    "workspace.member-left": [
      "Members who left",
      peopleIcon,
      did("left this workspace"),
    ],
    "workspace.member-leave-attempted": [
      "Members who tried to leave",
      peopleIcon,
      did("tried to leave this workspace"),
    ],
    "api-token-created": [
      "Tokens created",
      keyIcon,
      did("created an access token or a calendar address"),
    ],
    "api-token-revoked": [
      "Tokens revoked",
      keyIcon,
      did("revoked an access token or a calendar address"),
    ],
    "integrations.dav-configure": [
      "Connections added",
      linkIcon,
      did("connected a calendar or an address book"),
    ],
    "integrations.dav-sync": [
      "Connections read",
      linkIcon,
      did("read a connected calendar or address book"),
    ],
    "integrations.dav-disable": [
      "Connections turned off",
      linkIcon,
      did("disconnected a calendar or an address book"),
    ],
  },
  "Accounts": {
    "authentication.succeeded": ["Sign-ins", shieldIcon, did("signed in")],
    "authentication.failed": [
      "Failed sign-ins",
      shieldIcon,
      ({ event, their }) =>
        event.actor.id
          ? say`Signing in to ${their} account failed`
          : say`Signing in failed`,
    ],
    "identity.session-revoked": [
      "Devices signed out",
      signOutIcon,
      ({ event, who }) =>
        detail(event, "current") === true
          ? say`${who} signed out`
          : say`${who} signed out another device`,
    ],
    "legal-document-accepted": [
      "Terms accepted",
      fileIcon,
      did("accepted the terms"),
    ],
    "identity.deletion-attempted": [
      "Accounts to delete",
      trashIcon,
      ({ who, you }) =>
        say`${who} asked to delete ${you ? "your" : "their"} account`,
    ],
  },
};

/** The groups whose events can be about one person. */
const PERSONAL: ReadonlySet<string> = new Set([
  "People",
  "Contact and journal",
  "Tasks and reminders",
  "Gifts, debts, and files",
  "Import and export",
]);

export interface KindGroup {
  readonly kinds: readonly {
    readonly action: string;
    readonly label: string;
  }[];
  readonly name: string;
}

/** What the filter offers; about one person, only what can be about them. */
export function kindGroups(onePerson: boolean): readonly KindGroup[] {
  return Object.entries(KINDS)
    .filter(([name]) => !onePerson || PERSONAL.has(name))
    .map(([name, kinds]) => ({
      kinds: Object.entries(kinds).map(([action, [label]]) => ({
        action,
        label,
      })),
      name,
    }));
}

const ALL: ReadonlyMap<string, Kind> = new Map(
  Object.values(KINDS).flatMap((kinds) => Object.entries(kinds)),
);

/** What came from Monica, or is newer than this page, in its own words. */
const inItsOwnWords: Tell = ({ event, person, who }) =>
  say`${sentence(event.action.replaceAll(/[._-]+/g, " ").trim())}${
    event.person ? say`: ${person}` : ""
  } (${who})`;

const FIELDS: Readonly<Record<string, string>> = {
  activityTypeId: "the activity",
  body: "the text",
  calledAt: "when it was",
  channelTypeId: "where it was written",
  contactMethodId: "the number or address",
  contactWasCaller: "who called",
  content: "the text",
  description: "the text",
  emotionIds: "the feelings",
  happenedAt: "when it was",
  isFavorited: "whether it is pinned",
  messages: "the messages",
  participantIds: "who it was with",
  summary: "the title",
  title: "the title",
};

const PRECISION: Readonly<Record<string, string>> = {
  day: "only the day",
  full: "day, month, and year",
  month: "only the month",
  month_day: "day and month",
  unknown: "unknown",
  year: "only the year",
  year_month: "month and year",
};

/** How much of a date was known. */
function known(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const date = value as {
    readonly isYearApproximate?: boolean;
    readonly precision?: string;
  };
  const words = PRECISION[date.precision ?? ""];
  return words && date.isYearApproximate ? `${words}, roughly` : words;
}

/** What else is known of a change, one line each: before and after. */
function changesOf(event: AuditEvent): readonly (readonly Piece[])[] {
  if (detail(event, "action") !== "update") return [];
  if (event.action === "people.person-date-updated") {
    const before = known(detail(event, "from"));
    const after = known(detail(event, "to"));
    return before && after && before !== after
      ? [say`Before: ${before}`, say`Now: ${after}`]
      : [];
  }
  if (event.action === "relationships.relationship-changed") {
    return event.relationshipType ? [say`Now: ${relation(event)}`] : [];
  }
  const fields = detail(event, "fields");
  if (!Array.isArray(fields)) return [];
  const words = new Set(fields.flatMap((name) => FIELDS[name] ?? []));
  return words.size > 0 ? [say`Changed: ${listed([...words])}`] : [];
}

export interface ToldEvent {
  /** What opens under the line; nothing when the line says it all. */
  readonly changes: readonly (readonly Piece[])[];
  readonly icon: string;
  readonly line: readonly Piece[];
}

/** One event the way a person would tell it. */
export function tell(event: AuditEvent, names: MemberNames): ToldEvent {
  const actor = actorOf(event, names);
  const you = actor === YOU;
  const [, icon, words] = ALL.get(event.action) ??
    ["", bookIcon, inItsOwnWords];
  const kind = detail(event, "kind");
  return {
    changes: changesOf(event),
    icon: typeof kind === "string" && kind in CONTACT_ICONS
      ? CONTACT_ICONS[kind as keyof typeof CONTACT_ICONS]
      : icon,
    line: words({
      event,
      names,
      person: personOf(event),
      their: you ? "your" : `${actor}’s`,
      // A name keeps the letter it starts with; a word of ours gets a capital.
      who: [FORMER, SOMEONE, YOU].includes(actor) ? sentence(actor) : actor,
      you,
    }),
  };
}
