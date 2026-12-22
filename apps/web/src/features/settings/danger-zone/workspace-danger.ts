/** What resetting a workspace takes away, counted and in words. */

import type { WorkspaceLifecyclePreview } from "../../../../../../packages/contracts/generated/auth-client.ts";

export type Counts = WorkspaceLifecyclePreview["counts"];

/** What the reader may miss, in the order they would. */
const THINGS: readonly (readonly [keyof Counts, string, string])[] = [
  ["people", "person", "people"],
  ["relationships", "relationship", "relationships"],
  ["notes", "note", "notes"],
  ["calls", "call", "calls"],
  ["messages", "message", "messages"],
  ["activities", "activity", "activities"],
  ["lifeEvents", "life event", "life events"],
  ["tasks", "task", "tasks"],
  ["reminders", "reminder", "reminders"],
  ["gifts", "gift", "gifts"],
  ["debts", "debt", "debts"],
  ["journalPosts", "journal entry", "journal entries"],
  ["files", "file", "files"],
  ["imports", "import", "imports"],
  ["exports", "export", "exports"],
];

const list = new Intl.ListFormat("en");
const number = new Intl.NumberFormat("en");

/** A number and what it counts, never on two lines. */
export function counted(count: number, one: string, many: string): string {
  return `${number.format(count)}\u00a0${count === 1 ? one : many}`;
}

export function whatGoes(counts: Counts): string {
  return list.format([
    ...THINGS.filter(([thing]) => counts[thing] > 0).map((
      [thing, one, many],
    ) => counted(counts[thing], one, many)),
    // Counted with the address books they brought, so without the number.
    ...(counts.integrations > 0 ? ["connected services"] : []),
    "your lists and labels",
    "open invitations",
    "access tokens and calendar links",
    "the history of who changed what",
  ]);
}
