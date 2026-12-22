/**
 * What a chosen file is, how past imports are listed, and the words for an
 * import that was refused.
 */

import type {
  CsvColumnTarget,
  ImportSummary,
  ProblemDetails,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { IMPORT_SOURCE_MAX_BYTES } from "../../../../../../packages/contracts/imports.ts";

/* ---- A chosen file ---- */

/** What the API is sent for a file, or why it cannot be sent. */
export type Recognized =
  | { readonly problem: string }
  | { readonly source: unknown };

const TOO_LARGE = "This file is larger than 1.5 MB, the most that can be read.";
const MONICA_SQL = /^\s*(?:#|--|\/\*|SET\s|INSERT\s)/i;

/**
 * The kind of a file is read from the file itself, so nobody is asked for it.
 * Contacts have to be UTF-8, or the names in them would come in garbled.
 */
function recognize({ name, type }: File, bytes: Uint8Array): Recognized {
  let isUtf8 = true;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    isUtf8 = false;
    text = new TextDecoder().decode(bytes);
  }
  if (!text.trim()) return { problem: "This file is empty." };
  const isCsv = /\.csv$/i.test(name) || type === "text/csv";
  if (!isCsv && MONICA_SQL.test(text)) {
    return { source: { format: "monica-sql", text } };
  }
  if (isCsv || /^BEGIN:VCARD/im.test(text)) {
    return isUtf8 ? { source: { format: isCsv ? "csv" : "vcard", text } } : {
      problem:
        "This file isn’t saved as UTF-8. Save it that way and choose it again.",
    };
  }
  try {
    const source = JSON.parse(text) as
      | { readonly format?: unknown; readonly version?: unknown }
      | null;
    return source?.format === "monica-json" && source.version === 1
      ? { source }
      : {
        problem:
          "This JSON file can’t be read here. From Monica, choose the SQL export.",
      };
  } catch {
    return { problem: "This kind of file can’t be read here." };
  }
}

export async function readImportFile(file: File): Promise<Recognized> {
  if (file.size > IMPORT_SOURCE_MAX_BYTES) return { problem: TOO_LARGE };
  try {
    return recognize(file, new Uint8Array(await file.arrayBuffer()));
  } catch {
    return { problem: "This file couldn’t be read. Choose it again." };
  }
}

/** Everything a column of a CSV can hold, as the person form names it. */
export const COLUMN_NAMES: Readonly<Record<CsvColumnTarget, string>> = {
  ignore: "Leave out",
  givenName: "First name",
  familyName: "Last name",
  middleName: "Middle name",
  nickname: "Nickname",
  email: "Email",
  phone: "Phone",
  street: "Street",
  city: "City",
  region: "Region",
  postalCode: "Postal code",
  country: "Country",
  birthday: "Birthday",
  note: "Note",
  company: "Company",
  jobTitle: "Job title",
};

/** Why nothing came in, in the page's own words where the server's are not. */
export function importProblem(problem: ProblemDetails | undefined): string {
  switch (problem?.code) {
    case "import_invalid":
      return `This file can’t be imported. ${problem.detail}`;
    case "import_too_large":
      return TOO_LARGE;
    case "import_mapping_invalid":
      return "One column has to hold names, emails, or phone numbers.";
    case "import_contact_type_decision_required":
    case "import_monica_choice_required":
    case "import_monica_choices_changed":
    case "import_not_found":
      return "Something changed since this file was read. Choose it again.";
    default:
      return "That didn’t work. Try again.";
  }
}

/* ---- Past imports ---- */

const FILE_KINDS: Readonly<Record<ImportSummary["sourceProfile"], string>> = {
  csv: "Spreadsheet (CSV)",
  json_export: "Monica (JSON)",
  sql_export: "Monica (SQL)",
  vcf: "Address book (vCard)",
};

export function fileKind(run: ImportSummary): string {
  return FILE_KINDS[run.sourceProfile];
}

export function rowCount(rows: number): string {
  return rows === 1 ? "1 row" : `${rows} rows`;
}

/** Whether a file was read and nothing of it has come in yet. */
export function isWaiting({ status }: ImportSummary): boolean {
  return status === "pending" || status === "dry_run";
}

/** Where a past import leads: on with it, or to what came of it. */
export function importHref(run: ImportSummary): string {
  return isWaiting(run)
    ? `/app/settings/import/new?import=${run.importId}`
    : `/app/settings/import/${run.importId}`;
}

/**
 * Past imports, the newest first. A file that was read and then given up for
 * another one is only in the way, so it is set aside.
 */
export function pastImports(runs: readonly ImportSummary[]): {
  readonly aside: readonly ImportSummary[];
  readonly shown: readonly ImportSummary[];
} {
  const last = runs.findIndex(({ status }) => status === "completed");
  const isAside = (run: ImportSummary, index: number) =>
    last !== -1 && index > last && isWaiting(run);
  return {
    aside: runs.filter(isAside),
    shown: runs.filter((run, index) => !isAside(run, index)),
  };
}

/** The import the address of a new one goes on with, if it names one. */
export function resumedImportId(search: string): string | undefined {
  const id = new URLSearchParams(search).get("import") ?? "";
  return /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
}

/** The import the address of a report names. */
export function reportImportId(pathname: string): string | undefined {
  return pathname.match(/\/app\/settings\/import\/([0-9a-f-]{36})\/?$/i)?.[1];
}
