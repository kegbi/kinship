import { describe, expect, it } from "vitest";
import type { ImportantDate } from "../../../../../packages/contracts/generated/auth-client.ts";
import {
  anniversary,
  dateNote,
  dateWords,
  nextTime,
  sortDates,
  yearsBy,
} from "./dates.ts";

const today = "2026-12-21";
const date = (parts: Partial<ImportantDate>): ImportantDate => ({
  createdAt: "2026-01-01T00:00:00Z",
  id: "00000000-0000-4000-8000-000000000001",
  isAgeBased: false,
  isYearApproximate: false,
  kind: "birthday",
  personId: "00000000-0000-4000-8000-000000000002",
  precision: "full",
  scheduling: "annual-reminder",
  updatedAt: "2026-01-01T00:00:00Z",
  ...parts,
});
const birthday = date({ day: 24, month: 12, year: 1988 });

describe("a date in words", () => {
  it.each([
    [{ day: 24, month: 12, year: 1988 }, "24 December 1988"],
    [{ month: 12, year: 1988 }, "December 1988"],
    [{ day: 24, month: 12 }, "24 December"],
    [{ year: 1988 }, "1988"],
    [{ isYearApproximate: true, year: 1988 }, "about 1988"],
    [
      { day: 24, isYearApproximate: true, month: 12, year: 1988 },
      "24 December, about 1988",
    ],
    [{}, "Date unknown"],
  ])("says only what is known of %j", (parts, words) => {
    expect(dateWords({ precision: "full", ...parts }, "en-GB")).toBe(words);
  });

  it("comes round again, on the 28th when there is no 29 February", () => {
    expect(nextTime(birthday, today)).toBe("2026-12-24");
    expect(nextTime(birthday, "2026-12-25")).toBe("2027-12-24");
    const leap = date({ day: 29, month: 2, year: 2000 });
    expect(nextTime(leap, today)).toBe("2027-02-28");
    expect(nextTime(leap, "2028-01-01")).toBe("2028-02-29");
    expect(nextTime(date({ month: 2, year: 2000 }), today)).toBeUndefined();
  });

  it("counts whole years only", () => {
    expect(yearsBy(birthday, today)).toBe(37);
    expect(yearsBy(birthday, "2026-12-24")).toBe(38);
    expect(yearsBy(date({ day: 24, month: 12 }), today)).toBeUndefined();
    expect(yearsBy(date({ year: 2027 }), today)).toBeUndefined();
  });
});

describe("what stands beside a date", () => {
  it("is the age, and what they turn once the day is near", () => {
    expect(dateNote(birthday, today, "en")).toBe("38 on Thursday");
    expect(dateNote(birthday, "2026-12-24", "en")).toBe("38 today");
    expect(dateNote(birthday, "2026-06-01", "en")).toBe("37 years old");
    expect(dateNote(date({ day: 22, month: 12 }), today, "en"))
      .toBe("Birthday tomorrow");
  });

  it("never counts on for somebody who died", () => {
    expect(dateNote(birthday, today, "en", { deceased: true })).toBe(
      "Birthday",
    );
  });

  it("says on the day how many years it has been", () => {
    expect(anniversary(birthday, "2026-12-24")).toEqual({
      note: "Birthday",
      title: "Turns 38",
    });
    expect(
      anniversary(
        date({
          day: 14,
          kind: "custom",
          label: "Wedding",
          month: 1,
          year: 2016,
        }),
        "2027-01-14",
      ),
    ).toEqual({ note: "11 years", title: "Wedding" });
  });

  it("puts the birthday first and the rest from the oldest", () => {
    const wedding = date({ id: "b", kind: "custom", year: 2016 });
    const moved = date({ id: "c", kind: "custom", year: 2012 });
    expect(sortDates([wedding, moved, birthday])).toEqual([
      birthday,
      moved,
      wedding,
    ]);
  });
});
