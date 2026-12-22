/** What an export can be, and the words its page says about one. */

import type {
  ExportFormat,
  ExportSummary,
  ProblemDetails,
} from "../../../../../../packages/contracts/generated/auth-client.ts";

export interface FormatChoice {
  readonly id: ExportFormat;
  readonly label: string;
  /** What is in the file, and what it is good for. */
  readonly note: string;
}

export const EXPORT_FORMATS: readonly FormatChoice[] = [
  {
    id: "csv",
    label: "Spreadsheet (CSV)",
    note: "People, contact details, and dates, as tables in one ZIP file.",
  },
  {
    id: "vcard",
    label: "Address book (vCard)",
    note:
      "Names, email addresses, and phone numbers, for a phone or another address book.",
  },
  {
    id: "json",
    label: "Monica (JSON)",
    note:
      "Names, descriptions, and food notes, which Monica and Kinship can import.",
  },
];

export function formatLabel(format: ExportFormat): string {
  return EXPORT_FORMATS.find(({ id }) => id === format)!.label;
}

export function peopleCount(count: number): string {
  return count === 1 ? "1 person" : `${count} people`;
}

/** Whether its file can still be downloaded; if not, the words that say so. */
export function goneBecause(
  run: ExportSummary,
  now: number = Date.now(),
): string | undefined {
  if (
    run.status === "expired" ||
    run.expiresAt !== undefined && Date.parse(run.expiresAt) <= now
  ) return "No longer kept";
  return run.status === "completed" ? undefined : "Not finished";
}

/** Why no file came, in the page's own words where the server's are not. */
export function exportProblem(problem: ProblemDetails | undefined): string {
  switch (problem?.code) {
    case "reauthentication_required":
    case "authentication_rate_limited":
      return problem.detail;
    case "export_too_large":
      return "An export holds at most 500 people, and this workspace has more.";
    default:
      return "The export didn’t finish. Try again.";
  }
}
