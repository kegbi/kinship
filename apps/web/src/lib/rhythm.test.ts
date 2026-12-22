import { describe, expect, it } from "vitest";
import { type Rhythm, rhythmWords, ringOf } from "./rhythm.ts";

const today = "2026-12-21";
const member = { effectiveTimezone: "Europe/Berlin", locale: "en-GB" };
const every2Weeks = (nextDueAt: string): Rhythm => ({
  intervalCount: 2,
  intervalUnit: "week",
  nextDueAt,
});

describe("staying in touch", () => {
  it.each([
    ["2027-01-03T12:00:00Z", "next by 3 January", false, 93],
    ["2026-12-24T12:00:00Z", "next by Thursday", false, 21],
    ["2026-12-21T12:00:00Z", "due today", false, 0],
    // Midnight in Berlin has passed although it is still the day before in UTC.
    ["2026-12-20T23:30:00Z", "due today", false, 0],
    ["2026-12-18T12:00:00Z", "3 days late", true, 0],
  ])("at %s says %s", (nextDueAt, next, late, left) => {
    const rhythm = every2Weeks(nextDueAt);
    expect(rhythmWords(rhythm, today, member)).toEqual({
      every: "every 2 weeks",
      late,
      next,
    });
    expect(ringOf(rhythm, today, member)).toEqual({ late, left });
  });

  it("draws no ring for somebody without a rhythm", () => {
    expect(ringOf(undefined, today, member)).toBeUndefined();
  });
});
