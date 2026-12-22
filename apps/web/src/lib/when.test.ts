import { describe, expect, it } from "vitest";
import {
  addDays,
  agoWords,
  aheadWords,
  clockTime,
  dayHead,
  dayOf,
  daysBetween,
  dueAllDay,
  endOfDay,
  everyWords,
  exactTime,
  instantAt,
  lateWords,
  longDay,
  sentence,
  shortDate,
  wallClock,
} from "./when.ts";

const today = "2026-12-21";

describe("dates in words", () => {
  it("takes a day in the member's zone, not the machine's", () => {
    expect(dayOf("2026-12-21T23:30:00Z", "Europe/Berlin")).toBe("2026-12-22");
    expect(dayOf("2026-12-21T23:30:00Z", "America/New_York")).toBe(today);
  });

  it.each([
    ["2026-12-21", "Today"],
    ["2026-12-22", "Tomorrow"],
    ["2026-12-23", "Wed 23"],
    ["2026-12-28", "Mon 28"],
    ["2026-12-29", "Dec 29"],
    ["2027-01-09", "Jan 9"],
  ])("heads the list of %s with %s", (day, head) => {
    expect(dayHead(day, today, "en")).toBe(head);
  });

  it("counts days across a clock change", () => {
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it.each([
    ["2026-12-21", "today"],
    ["2026-12-20", "yesterday"],
    ["2026-12-12", "9 days ago"],
    ["2026-12-07", "2 weeks ago"],
    ["2026-10-12", "10 weeks ago"],
    ["2026-09-20", "3 months ago"],
    ["2024-12-01", "2 years ago"],
  ])("says %s was %s", (day, words) => {
    expect(agoWords(day, today)).toBe(words);
  });

  it.each([
    ["2026-12-21", "today"],
    ["2026-12-22", "tomorrow"],
    ["2026-12-24", "Thursday"],
    ["2026-12-28", "28 Dec"],
    ["2027-01-09", "9 Jan"],
    ["2028-01-09", "9 Jan 2028"],
  ])("says %s is %s", (day, words) => {
    expect(aheadWords(day, today, "en-GB")).toBe(words);
  });

  it("says how late something is, at least a day", () => {
    expect(lateWords("2026-12-19", today)).toBe("2 days late");
    expect(lateWords("2026-12-21", today)).toBe("1 day late");
    expect(lateWords("2026-11-05", today)).toBe("6 weeks late");
  });

  it("names a rhythm, a long day, and an old date with its year", () => {
    expect(everyWords(1, "week")).toBe("every week");
    expect(everyWords(3, "month")).toBe("every 3 months");
    expect(longDay(today, "en-GB")).toBe("Monday 21 December");
    expect(shortDate("2024-05-30", today, "en-GB")).toBe("30 May 2024");
    expect(sentence("yesterday")).toBe("Yesterday");
  });

  it("writes a time in the member's zone and survives an unknown locale", () => {
    const berlin = { effectiveTimezone: "Europe/Berlin", locale: "en-GB" };
    expect(clockTime("2026-12-21T16:00:00Z", berlin)).toBe("17:00");
    expect(exactTime("2026-12-20T17:40:00Z", berlin)).toContain("18:40");
    expect(
      clockTime("2026-12-21T16:00:00Z", {
        effectiveTimezone: "Nowhere/Else",
        locale: "en-GB",
      }),
    ).toMatch(/16:00|4:00/);
  });

  it.each([
    ["2026-12-21T17:05", "Europe/Berlin", "2026-12-21T16:05:00.000Z"],
    ["2026-07-01T09:00", "America/New_York", "2026-07-01T13:00:00.000Z"],
    // The clocks change that night; each side keeps its own offset.
    ["2026-03-29T00:30", "Europe/Berlin", "2026-03-28T23:30:00.000Z"],
    ["2026-03-29T12:00", "Europe/Berlin", "2026-03-29T10:00:00.000Z"],
  ])("reads and writes the clock %s in %s", (wall, zone, instant) => {
    expect(instantAt(wall, zone)).toBe(instant);
    expect(wallClock(instant, zone)).toBe(wall);
  });

  it("answers nothing for what is not a time", () => {
    expect(instantAt("", "UTC")).toBeUndefined();
  });

  it("keeps a day without a time until that day is over", () => {
    const due = endOfDay(today, "Europe/Berlin")!;
    expect(due).toBe("2026-12-21T22:59:00.000Z");
    expect(dueAllDay(due, "Europe/Berlin")).toBe(true);
    expect(dueAllDay("2026-12-21T16:00:00Z", "Europe/Berlin")).toBe(false);
  });
});
