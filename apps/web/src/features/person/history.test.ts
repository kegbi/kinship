import { describe, expect, it } from "vitest";
import type { PersonTimelineItem } from "../../../../../packages/contracts/generated/auth-client.ts";
import type { Member } from "../../lib/member.ts";
import { historyDate, historyGroups } from "./history.ts";

const member: Member = {
  effectiveTimezone: "Europe/Berlin",
  locale: "en-GB",
  nameOrder: "given_family_nickname",
  role: "owner",
  workspaceId: "w",
};
const today = "2026-12-21";
const item = (
  occurredAt: string,
  rest: Partial<PersonTimelineItem> = {},
): PersonTimelineItem => ({
  datePrecision: "full",
  id: occurredAt,
  kind: "note",
  occurredAt,
  ...rest,
});
const date = (at: string, rest?: Partial<PersonTimelineItem>) => {
  const { heading, label } = historyDate(item(at, rest), member, today);
  return [heading, label];
};

describe("where an entry stands", () => {
  it("counts days in the member's own zone", () => {
    expect(date("2026-12-20T23:30:00Z")).toEqual(["December", "Today"]);
    expect(date("2026-12-20T12:00:00Z")).toEqual(["December", "Sun 20"]);
  });

  it("puts what is older under its year", () => {
    expect(date("2026-10-08T12:00:00Z")).toEqual([
      "Earlier this year",
      "8 Oct",
    ]);
    expect(date("2024-05-25T12:00:00Z")).toEqual(["2024", "25 May"]);
  });

  it("shows only what is known of a date", () => {
    const event = (
      datePrecision: PersonTimelineItem["datePrecision"],
      calendarDate: NonNullable<PersonTimelineItem["calendarDate"]>,
    ) =>
      date("2021-09-01T00:00:00Z", {
        calendarDate,
        datePrecision,
        kind: "life-event",
      });
    expect(event("year_month", { month: 9, year: 2021 })).toEqual([
      "2021",
      "Sept",
    ]);
    expect(event("year", { year: 2012 })).toEqual(["2012", ""]);
    expect(event("month_day", { day: 9, month: 1 })).toEqual([
      "Year unknown",
      "9 Jan",
    ]);
    expect(event("unknown", {})).toEqual(["Year unknown", ""]);
  });

  it("starts a heading once for entries that follow each other", () => {
    const groups = historyGroups(
      [
        item("2026-12-20T12:00:00Z"),
        item("2026-12-18T12:00:00Z"),
        item("2025-03-01T12:00:00Z"),
      ],
      member,
      today,
    );
    expect(groups.map(({ heading, rows }) => [heading, rows.length])).toEqual([
      ["December", 2],
      ["2025", 1],
    ]);
  });
});
