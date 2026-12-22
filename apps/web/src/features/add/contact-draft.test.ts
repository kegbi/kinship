import { describe, expect, it } from "vitest";
import {
  type ContactDraft,
  contactInput,
  draftProblem,
  newDraft,
  splitWords,
  withKind,
} from "./contact-draft.ts";

const ada = { id: "00000000-0000-4000-8000-00000000000a", name: "Ada" };
const ben = { id: "00000000-0000-4000-8000-00000000000b", name: "Ben" };
const requestId = "00000000-0000-4000-8000-0000000000ff";
const zone = "Europe/Berlin";
const now = new Date("2026-12-21T16:05:00.000Z");
const written = (draft: Partial<ContactDraft>, kind = draft.kind ?? "note") =>
  contactInput(
    { ...newDraft(kind, [ada]), ...draft },
    requestId,
    zone,
    now,
  );

describe("the first line", () => {
  it("is the title and the rest follows it", () => {
    expect(splitWords("  Dinner at theirs \n\nNew focaccia. \n")).toEqual({
      rest: "New focaccia.",
      title: "Dinner at theirs",
    });
    expect(splitWords("Coffee")).toEqual({ rest: "", title: "Coffee" });
  });

  it("of one very long paragraph is shortened without losing any of it", () => {
    const long = "word ".repeat(200).trim();
    const { rest, title } = splitWords(long);
    expect(title.length).toBeLessThanOrEqual(500);
    expect(title.endsWith("word…")).toBe(true);
    expect(rest).toBe(long);
  });
});

describe("what a contact sends", () => {
  it("sends a note whole, pinned only when asked", () => {
    expect(written({ words: " Allergic to shellfish\n" })).toEqual({
      body: "Allergic to shellfish",
      kind: "note",
      personId: ada.id,
      requestId,
    });
    expect(written({ pinned: true, words: "x" })).toMatchObject({
      isFavorited: true,
    });
  });

  it("sends a call without words, and who called", () => {
    expect(written({ fromThem: true, kind: "call" })).toEqual({
      calledAt: "2026-12-21T16:05:00.000Z",
      contactWasCaller: true,
      kind: "call",
      personId: ada.id,
      requestId,
    });
  });

  it("sends one line as the message and a first line as its title", () => {
    expect(written({ kind: "conversation", words: "Sauna, sleeps six?" }))
      .toMatchObject({
        messages: [{
          content: "Sauna, sleeps six?",
          direction: "outbound",
          writtenAt: "2026-12-21T16:05:00.000Z",
        }],
      });
    const titled = written({
      channel: ben,
      fromThem: true,
      kind: "conversation",
      words: "The cabin\nSauna, sleeps six?",
    });
    expect(titled).toMatchObject({
      channelTypeId: ben.id,
      messages: [{ content: "Sauna, sleeps six?", direction: "inbound" }],
      title: "The cabin",
    });
  });

  it("sends a meeting with everyone, its feelings, and its category", () => {
    expect(written({
      category: { id: ben.id, name: "Meal" },
      feelings: [ada],
      kind: "activity",
      people: [ada, ben],
      words: "Dinner\nFocaccia.",
    })).toEqual({
      activityTypeId: ben.id,
      description: "Focaccia.",
      emotionIds: [ada.id],
      happenedAt: "2026-12-21T16:05:00.000Z",
      kind: "activity",
      participantIds: [ada.id, ben.id],
      requestId,
      summary: "Dinner",
    });
  });

  it("names a meeting nobody described", () => {
    const meal = { id: ben.id, name: "Meal" };
    expect(written({ kind: "activity" })).toMatchObject({ summary: "Met up" });
    expect(written({ category: meal, kind: "activity" }))
      .toMatchObject({ summary: "Meal" });
  });

  it("keeps the clock time when it was yesterday, in the member's zone", () => {
    expect(written({ kind: "call", when: { is: "yesterday" } }))
      .toMatchObject({ calledAt: "2026-12-20T16:05:00.000Z" });
    expect(
      written({ kind: "call", when: { at: "2026-12-18T19:30", is: "date" } }),
    ).toMatchObject({ calledAt: "2026-12-18T18:30:00.000Z" });
  });
});

describe("what is missing", () => {
  const problem = (draft: ContactDraft) => draftProblem(draft, zone, now);

  it("asks for a person, for words in a note, and for a day that has been", () => {
    expect(problem(newDraft("call"))).toBe("people");
    expect(problem(newDraft("note", [ada]))).toBe("words");
    expect(problem(newDraft("call", [ada]))).toBeUndefined();
    const on = (at: string): ContactDraft => ({
      ...newDraft("call", [ada]),
      when: { at, is: "date" },
    });
    expect(problem(on(""))).toBe("when");
    expect(problem(on("2026-12-24T10:00"))).toBe("when");
    expect(problem(on("2026-12-21T17:05"))).toBeUndefined();
  });
});

it("keeps only one person when a meeting becomes a call", () => {
  const meeting = newDraft("activity", [ada, ben]);
  expect(withKind(meeting, "call").people).toEqual([ada]);
});
