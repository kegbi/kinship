import { describe, expect, it } from "vitest";
import type {
  TodayAttention,
  TodayAttentionItem,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { memberOf } from "../../lib/member.ts";
import { preferences, workspaceSession } from "../../testing/fixtures.ts";
import { agendaOf, daySentence, laterWords } from "./agenda.ts";

const TODAY = "2026-12-21";
const member = memberOf(
  workspaceSession({ preferences: preferences({ locale: "en-GB" }) }),
);
const grace = { archived: false, id: "grace", name: "Grace Hollow" };
const joe = { archived: false, id: "joe", name: "Joe Bloggs" };

const task = (id: string, dueAt: string): TodayAttentionItem => ({
  dueAt,
  id,
  kind: "task",
  person: joe,
  title: `Task ${id}`,
});
const date = (
  dateKind: string,
  occursOn: string,
  years?: number,
): TodayAttentionItem => ({
  dateKind,
  dueAt: `${occursOn}T00:00:00Z`,
  id: `${dateKind}-${occursOn}`,
  kind: "important-date",
  occursOn,
  person: grace,
  title: "Married Tom",
  ...(years ? { years } : {}),
});
const reminder = (
  reminderStatus: "failed" | "pending",
  channel: "email" | "in_app" = "in_app",
): TodayAttentionItem => ({
  channel,
  dueAt: "2026-12-21T09:00:00Z",
  id: `reminder-${reminderStatus}`,
  kind: "reminder",
  occursOn: TODAY,
  person: joe,
  reminderStatus,
  title: "Water the plants",
});
const cadence: TodayAttentionItem = {
  dueAt: "2026-12-19T09:00:00Z",
  id: "cadence",
  intervalCount: 1,
  intervalUnit: "month",
  kind: "cadence",
  person: joe,
  title: "Reconnect with Joe Bloggs",
};

const agenda = (
  attention: Partial<TodayAttention["attention"]>,
  upcoming: TodayAttention["upcoming"] = [],
) =>
  agendaOf(
    {
      attention: { nextSevenDays: [], overdue: [], today: [], ...attention },
      date: TODAY,
      status: "ready",
      timezone: "UTC",
      upcoming,
    },
    member,
    new Date("2026-12-21T12:00:00Z"),
  );

describe("the day's agenda", () => {
  it("puts what is late first, then each day, and people to reach apart", () => {
    const { days, late, later, reachOut } = agenda({
      nextSevenDays: [
        task("c", "2026-12-23T23:59:00Z"),
        date("birthday", "2026-12-22", 42),
      ],
      overdue: [cadence, task("a", "2026-12-19T09:00:00Z")],
      today: [task("b", "2026-12-21T17:00:00Z")],
    }, [task("d", "2027-01-02T09:00:00Z")]);
    expect(late.map(({ title, when }) => [title, when?.words])).toEqual([
      ["Task a", "2 days late"],
    ]);
    expect(days.map(({ day, rows }) => [day, rows.map(({ title }) => title)]))
      .toEqual([
        ["2026-12-21", ["Task b"]],
        ["2026-12-22", ["Grace Hollow turns 42"]],
        ["2026-12-23", ["Task c"]],
      ]);
    expect(later.map((row) => laterWords(row, TODAY, member))).toEqual([
      "Task d by 2\u00a0Jan",
    ]);
    expect(reachOut.map(({ id }) => id)).toEqual(["cadence"]);
  });

  it("says a time only when the task has one, and warns once it has passed", () => {
    const [day] = agenda({
      today: [
        task("all day", "2026-12-21T23:59:00Z"),
        task("passed", "2026-12-21T09:00:00Z"),
        task("ahead", "2026-12-21T17:00:00Z"),
      ],
    }).days;
    expect(day!.rows.map(({ when }) => when)).toEqual([
      undefined,
      { late: true, words: "by 09:00" },
      { late: false, words: "by 17:00" },
    ]);
  });

  it.each([
    ["birthday", 42, "Grace Hollow turns 42", undefined],
    ["birthday", undefined, "Grace Hollow’s birthday", undefined],
    ["first_met", 1, "1 year since you met Grace Hollow", undefined],
    ["deceased", 3, "3 years since Grace Hollow died", undefined],
    ["custom", 10, "Married Tom", "Grace Hollow"],
  ])("names a %s with %s years", (kind, years, title, person) => {
    const [row] = agenda({ today: [date(kind, TODAY, years)] }).days[0]!.rows;
    expect([row!.title, row!.person?.name]).toEqual([title, person]);
  });

  it("marks a reminder that did not arrive, which only the member can end", () => {
    const [row] = agenda({ overdue: [reminder("failed", "email")] }).late;
    expect([row!.undelivered, row!.when?.late]).toEqual([true, true]);
    const [on] = agenda({ today: [reminder("pending")] }).days[0]!.rows;
    expect([on!.undelivered, on!.when?.words]).toEqual([false, "09:00"]);
  });
});

describe("the day in a sentence", () => {
  const late = [
    task("a", "2026-12-19T09:00:00Z"),
    task("b", "2026-12-20T09:00:00Z"),
  ];
  const due = [task("c", "2026-12-21T17:00:00Z")];

  it.each([
    [{ overdue: late, today: due }, "Two things are late, one is due today."],
    [{ overdue: late }, "Two things are late."],
    [{ today: due }, "One thing is due today."],
    [{}, "Nothing is due today, and nobody is waiting to hear from you."],
    [
      { overdue: [cadence], today: [date("birthday", TODAY)] },
      "Nothing is due today. Grace Hollow has a birthday today.",
    ],
    [
      { nextSevenDays: [date("birthday", "2026-12-22")], today: due },
      "One thing is due today. Grace Hollow has a birthday tomorrow.",
    ],
  ])("%#", (attention, words) => {
    expect(daySentence(agenda(attention), TODAY)).toBe(words);
  });

  it("leaves out what was just ticked", () => {
    expect(daySentence(agenda({ overdue: late }), TODAY, new Set(["a"])))
      .toBe("One thing is late.");
  });
});
