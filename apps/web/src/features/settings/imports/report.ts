/**
 * What an import's report says in words: what comes in, what is worth a look,
 * and what stays out.
 *
 * The API explains itself for whoever runs it, one coded sentence at a time.
 * Each code has a person's words here, with the numbers and names out of that
 * sentence; one without words is shown as it came.
 */

import type { ImportReport } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { peopleCount } from "../exports/exports.ts";

export interface ReportLines {
  readonly came: readonly string[];
  readonly left: readonly string[];
  readonly look: readonly string[];
  /** What was left out by the name Monica has for it, and how many. */
  readonly named: readonly string[];
}

type Diagnostic = ImportReport["diagnostics"][number];
type Part = "came" | "left" | "look";
/** The words for one code; `done` once the file has come in. */
type Words = (amount: number, message: string, done: boolean) => string;

function counted(amount: number, one: string, many = `${one}s`): string {
  return `${amount} ${amount === 1 ? one : many}`;
}

function are(amount: number): string {
  return amount === 1 ? "is" : "are";
}

/** What one person is in the file: a card of a vCard, a row of a CSV. */
function unit(message: string): string {
  return /\bcards?\b/.test(message) ? "card" : "row";
}

function amountIn({ message }: Diagnostic): number {
  return Number(/\d+/.exec(message)?.[0] ?? 0);
}

/** The parts of a vCard that stay out, for who never saw inside one. */
const VCARD_PARTS: Readonly<Record<string, string>> = {
  ANNIVERSARY: "Anniversaries",
  CATEGORIES: "Groups",
  GENDER: "Genders",
  GEO: "Places on a map",
  IMPP: "Chat names",
  LOGO: "Logos",
  PHOTO: "Photos",
  RELATED: "Relationships",
  ROLE: "Roles",
  SOUND: "Sounds",
};

const LINES: Readonly<Record<string, readonly [Part, Words]>> = {
  "age-based-date": [
    "look",
    () => "Birthdays known only by someone’s age: they have a year and no day",
  ],
  "already-imported": [
    "left",
    (n) => `${peopleCount(n)} who ${are(n)} here already`,
  ],
  "contact-type-by-name": [
    "came",
    (_, message) =>
      message.split(" because of ")[0]!
        .replace("will be filed under the custom type", "under")
        .replace(/"([^"]*)"/g, "“$1”"),
  ],
  "contact-without-name": [
    "left",
    (n, message) =>
      `${counted(n, unit(message))} without a name, email, or phone`,
  ],
  "deleted-person-skipped": [
    "left",
    (n) =>
      `${peopleCount(n)} deleted here, who ${
        n === 1 ? "stays" : "stay"
      } deleted`,
  ],
  "duplicate-in-source": [
    "left",
    (n, message) =>
      `${counted(n, unit(message))} that ${are(n)} in the file twice`,
  ],
  "file-imported-before": [
    "look",
    (n, message, done) =>
      `${
        counted(n, unit(message))
      } changed since you last imported this file, and ${
        done ? "came" : n === 1 ? "comes" : "come"
      } in as new`,
  ],
  "identity-conflict": [
    "look",
    (n) =>
      `${peopleCount(n)} who ${are(n)} here already and ${
        n === 1 ? "differs" : "differ"
      } in the file: what is here stays`,
  ],
  "identity-conflict-in-file": ["look", (_, message, done) => {
    const [, one, other] =
      /^Cards \d+ \((.*?)\) and \d+ \((.*?)\) share/.exec(message) ?? [];
    const who = one === undefined
      ? "the same person"
      : one === other
      ? one
      : `one person, ${one} and ${other}`;
    return `Two different cards for ${who}: ${
      done ? "the first came in" : "the first comes in"
    }`;
  }],
  "legacy-credentials-discarded": [
    "left",
    (n) => `${counted(n, "Monica login")}`,
  ],
  "missing-attachment": [
    "look",
    (n) =>
      `${
        counted(n, "photo or file", "photos or files")
      } the export names but doesn’t hold`,
  ],
  "missing-contact-type": [
    "look",
    (n, message, done) =>
      `${message.split(" will be skipped")[0]} that ${
        n === 1 ? "fits" : "fit"
      } no contact type${
        done
          ? ", left out"
          : `. To bring ${
            n === 1 ? "it" : "them"
          } in, add one under Lists and labels first`
      }`,
  ],
  "organization-without-title": [
    "left",
    (n) => `${counted(n, "company", "companies")} without a job title`,
  ],
  "orphaned-reference": [
    "left",
    (n) =>
      `${counted(n, "entry", "entries")} about someone who isn’t in the file`,
  ],
  "skipped-properties": ["left", (_, message) => {
    const names = /skipped: (.+?)\.(?: Photos are not imported\.)?$/
      .exec(message)?.[1] ?? message;
    return message.includes("vCard")
      ? names.replace(
        /[A-Z][A-Z\d-]*(?= \(\d+\))/g,
        (name) => VCARD_PARTS[name] ?? name,
      )
      : `Values that can’t be read: ${names}`;
  }],
  "unsupported-data": [
    "left",
    (n) => `${counted(n, "detail")} there is no place for here`,
  ],
};

const PART_OF: Readonly<Record<Diagnostic["severity"], Part>> = {
  info: "came",
  skipped: "left",
  warning: "look",
};

/** What comes along with the people, by Monica's name; the rest goes unsaid. */
const RECORDS: Readonly<Record<string, readonly [one: string, many: string]>> =
  {
    notes: ["note", "notes"],
    activities: ["activity", "activities"],
    calls: ["call", "calls"],
    relationships: ["relationship", "relationships"],
    reminders: ["reminder", "reminders"],
    addresses: ["address", "addresses"],
    pets: ["pet", "pets"],
    gifts: ["gift", "gifts"],
    debts: ["debt", "debts"],
    tags: ["tag", "tags"],
    photos: ["photo", "photos"],
    contacts_first_meeting: ["first meeting", "first meetings"],
    contacts_cadence: [
      "rhythm for staying in touch",
      "rhythms for staying in touch",
    ],
    entries: ["journal entry", "journal entries"],
    days: ["rated day", "rated days"],
    places: ["place", "places"],
    relationship_types: ["kind of relationship", "kinds of relationship"],
    activity_types: ["kind of activity", "kinds of activity"],
    life_event_types: ["kind of life event", "kinds of life event"],
    genders: ["gender", "genders"],
    audit_logs: ["line of history", "lines of history"],
  };

/** "contacts.food: 2 field value(s)…" is two of `contacts.food`. */
function named({ message }: Diagnostic): readonly [string, number] | undefined {
  const [, name, amount] = /^(\S+): (\d+) /.exec(message) ?? [];
  return name === undefined ? undefined : [name, Number(amount)];
}

const BY_NAME = ["excluded-table", "unsupported-field", "unsupported-table"];
/** Asked in the step itself, and over once it is answered. */
const ASKED = "contact-type-decisions";
const COMES_ALONG = "business-records";

function records({ diagnostics }: ImportReport): string | undefined {
  const amounts = new Map(
    diagnostics.filter(({ code }) => code === COMES_ALONG)
      .flatMap((diagnostic) => {
        const found = named(diagnostic);
        return found ? [found] : [];
      }),
  );
  return Object.entries(RECORDS).flatMap(([table, [one, many]]) => {
    const amount = amounts.get(table) ?? 0;
    return amount === 0 ? [] : [counted(amount, one, many)];
  }).join(", ") || undefined;
}

export function reportLines(report: ImportReport, done: boolean): ReportLines {
  const parts = {
    came: [] as string[],
    left: [] as string[],
    look: [] as string[],
    named: [] as string[],
  };
  const fresh = newPeople(report);
  // A finished import names them in its title, and a file that only has new
  // people does too.
  if (!done && fresh > 0 && fresh < report.counts.contacts) {
    parts.came.push(peopleCount(fresh));
  }
  const along = records(report);
  if (along) parts.came.push(along);
  for (const diagnostic of report.diagnostics) {
    const { code, message, severity } = diagnostic;
    if (code === ASKED || code === COMES_ALONG) continue;
    if (BY_NAME.includes(code)) {
      const found = named(diagnostic);
      if (found) parts.named.push(`${found[0]} (${found[1]})`);
      continue;
    }
    const [part, words] = LINES[code] ??
      [PART_OF[severity], () => message] as const;
    parts[part].push(words(amountIn(diagnostic), message, done));
  }
  return parts;
}

const NOT_NEW = [
  "already-imported",
  "deleted-person-skipped",
  "identity-conflict",
];

/** How many people would be new here, as far as the file can tell. */
export function newPeople({ counts, diagnostics }: ImportReport): number {
  return diagnostics.reduce(
    (people, diagnostic) =>
      NOT_NEW.includes(diagnostic.code)
        ? people - amountIn(diagnostic)
        : people,
    counts.contacts,
  );
}

/** A past import in one line: "214 people, 3 to look at". */
export function reportSummary(report: ImportReport): string {
  const fresh = newPeople(report);
  const look = reportLines(report, true).look.length;
  return (fresh > 0 ? peopleCount(fresh) : "Nobody new") +
    (look > 0 ? `, ${look} to look at` : "");
}
