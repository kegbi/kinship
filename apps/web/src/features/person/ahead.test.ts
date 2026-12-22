import { describe, expect, it } from "vitest";
import type {
  ImportantDate,
  Reminder,
  Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { type AheadInput, comingUp } from "./ahead.ts";

const now = new Date("2026-12-21T16:05:00Z");
const task = (id: string, dueAt?: string) =>
  ({ id, status: "open", title: id, ...(dueAt ? { dueAt } : {}) }) as Task;
const reminder = (
  id: string,
  occursOn: string,
  { status = "pending", ...more }: Partial<Reminder> & {
    readonly status?: "pending" | "sent";
  } = {},
) =>
  ({
    id,
    isActive: true,
    nextOccurrence: { occursOn, status },
    ...more,
  }) as Reminder;
const birthday = (id: string, month: number, day: number) =>
  ({ day, id, kind: "birthday", month, year: 1988 }) as ImportantDate;

const lines = (input: Partial<AheadInput>) =>
  comingUp({
    dates: [],
    deceased: false,
    now,
    reminders: [],
    tasks: [],
    timeZone: "Europe/Berlin",
    ...input,
  }).map(({ day, items, late }) =>
    `${late ? "late" : day ?? "any day"}: ${
      items.map(({ id }) => id).join(", ")
    }`
  );

describe("what is coming up", () => {
  it("puts tasks, reminders, and birthdays on one line of time", () => {
    expect(lines({
      dates: [birthday("turns 38", 12, 24)],
      reminders: [reminder("ask about the race", "2027-01-04")],
      tasks: [
        task("some day"),
        task("present", "2026-12-23T22:59:00Z"),
        task("deposit", "2026-12-21T17:00:00Z"),
        task("card", "2026-12-24T09:00:00Z"),
      ],
    })).toEqual([
      "2026-12-21: deposit",
      "2026-12-23: present",
      "2026-12-24: turns 38, card",
      "2027-01-04: ask about the race",
      "any day: some day",
    ]);
  });

  it("starts with what is left from before today", () => {
    expect(lines({
      reminders: [reminder("never delivered", "2026-12-18")],
      tasks: [
        task("this morning", "2026-12-21T08:00:00Z"),
        task("last week", "2026-12-14T08:00:00Z"),
      ],
    })).toEqual([
      "late: last week, never delivered",
      "2026-12-21: this morning",
    ]);
  });

  it("leaves out what stands there already, is over, or is far away", () => {
    expect(lines({
      dates: [birthday("in summer", 6, 1)],
      reminders: [
        reminder("birthday again", "2026-12-24", { follows: "important-date" }),
        reminder("paused", "2026-12-24", { isActive: false }),
        reminder("delivered", "2026-12-18", { status: "sent" }),
      ],
    })).toEqual([]);
    expect(lines({
      reminders: [reminder("this morning", "2026-12-21", { status: "sent" })],
    })).toEqual(["2026-12-21: this morning"]);
  });

  it("does not count birthdays of somebody who died", () => {
    expect(lines({ dates: [birthday("b", 12, 24)], deceased: true }))
      .toEqual([]);
  });
});
