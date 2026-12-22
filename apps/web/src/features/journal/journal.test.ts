import { describe, expect, it } from "vitest";
import {
  journalDays,
  newPostWords,
  postItem,
  ratingChange,
  ratingIsKnown,
  ratingItem,
  withItems,
} from "./journal.ts";

const saved = {
  createdAt: "2026-08-20T09:00:00Z",
  updatedAt: "2026-08-20T09:00:00Z",
};
const post = (id: string, occurredAt: string) =>
  postItem({ ...saved, body: `About ${id}`, id, occurredAt });
const rating = (
  id: string,
  ratedOn: string,
  value: number,
  comment?: string,
) =>
  ratingItem({
    ...saved,
    ...(comment ? { comment } : {}),
    id,
    ratedOn,
    rating: value,
  });

describe("the journal's days", () => {
  it("brings what belongs together under the member’s own day", () => {
    const items = [
      post("late", "2026-08-19T23:30:00Z"),
      post("noon", "2026-08-19T01:00:00Z"),
      rating("rated", "2026-08-20", 4),
    ];
    const shape = (zone: string) =>
      journalDays(items, zone).map(({ day, posts, rating }) => [
        day,
        posts.map(({ id }) => id),
        rating?.dayRating.rating,
      ]);

    expect(shape("Pacific/Auckland")).toEqual([
      ["2026-08-20", ["late"], 4],
      ["2026-08-19", ["noon"], undefined],
    ]);
    expect(shape("UTC")).toEqual([
      ["2026-08-20", [], 4],
      ["2026-08-19", ["late", "noon"], undefined],
    ]);
  });

  it("puts what was saved in the place of its older self", () => {
    const items = [
      post("one", "2026-08-20T09:00:00Z"),
      rating("old", "2026-08-20", 2),
      post("two", "2026-08-18T09:00:00Z"),
    ];
    const next = withItems(items, [
      post("one", "2026-08-17T09:00:00Z"),
      rating("new", "2026-08-20", 5),
    ]);
    expect(next.map(({ id }) => id)).toEqual(["new", "two", "one"]);
  });

  it("does not take a day for unrated while its rating may still come", () => {
    const reached = "2026-08-18T09:00:00Z";
    expect(ratingIsKnown("2026-08-19", reached)).toBe(true);
    expect(ratingIsKnown("2026-08-18", reached)).toBe(false);
    expect(ratingIsKnown("2026-08-18", undefined)).toBe(true);
  });
});

describe("what new words send", () => {
  it.each([
    ["First snow\nWalked home the long way.", {
      body: "Walked home the long way.",
      title: "First snow",
    }],
    ["  First snow \n", { body: "First snow" }],
    [`${"x".repeat(501)}\nmore`, { body: `${"x".repeat(501)}\nmore` }],
  ])("names them by their first line when more follows: %j", (words, sent) => {
    expect(newPostWords(words)).toEqual(sent);
  });
});

describe("what an entry asks of the ratings", () => {
  const [monday, sunday] = ["2026-08-17", "2026-08-16"];
  const words = post("words", `${monday}T09:00:00Z`);
  const plain = rating("plain", monday, 2);
  const said = rating("said", monday, 2, "Long day");
  const there = rating("there", sunday, 5, "Sun");
  const change = (
    items: Parameters<typeof journalDays>[0],
    to: Parameters<typeof ratingChange>[1],
  ) => {
    const days = journalDays(items, "UTC");
    return ratingChange(days.find(({ day }) => day === monday)!, to, days);
  };

  it("saves, keeps, or takes back the rating of its own day", () => {
    expect(change([words], { day: monday, rating: 4 }))
      .toEqual({ input: { ratedOn: monday, rating: 4 } });
    expect(change([words, plain], { day: monday, rating: 2 })).toBeUndefined();
    expect(change([words, plain], { day: monday, rating: undefined }))
      .toEqual({ gone: "plain" });
    // Leaving the remark out would erase it, and so would taking it back.
    expect(change([words, said], { day: monday, rating: 3 })).toEqual({
      input: { comment: "Long day", ratedOn: monday, rating: 3 },
      itemId: "said",
    });
    expect(change([words, said], { day: monday, rating: undefined }))
      .toBeUndefined();
  });

  it("takes a plain rating along to another day, unless either day needs its own", () => {
    const moved = { day: sunday, rating: 2 };
    expect(change([words, plain], moved))
      .toEqual({ gone: "plain", input: { ratedOn: sunday, rating: 2 } });
    const other = post("other", `${monday}T10:00:00Z`);
    expect(change([words, plain, other], moved)).toBeUndefined();
    expect(change([words, said], moved)).toBeUndefined();
    expect(change([words, plain, there], moved)).toBeUndefined();
  });
});
