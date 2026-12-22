import { describe, expect, it } from "vitest";
import {
  type ContactEntry,
  entryOfInteraction,
  entryOfTimeline,
  entryWords,
  firstLine,
  peopleWords,
} from "./contacts.ts";

const john = { id: "john", name: "John" };
const at = "2026-12-20T16:05:00Z";
const words = (entry: Partial<ContactEntry>) =>
  entryWords({
    at,
    feelings: [],
    id: "1",
    kind: "note",
    messages: [],
    people: [],
    pinned: false,
    ...entry,
  }, john);

describe("a first line", () => {
  it("is the title while it is short enough to be one", () => {
    expect(firstLine("Cabin weekend\n\n13 to 15 February.")).toEqual({
      text: "13 to 15 February.",
      title: "Cabin weekend",
    });
    expect(firstLine("  Allergic to shellfish ")).toEqual({
      title: "Allergic to shellfish",
    });
    const paragraph = "word ".repeat(40).trim();
    expect(firstLine(`${paragraph}\nmore`)).toEqual({
      text: `${paragraph}\nmore`,
    });
    expect(firstLine(undefined)).toEqual({});
  });
});

describe("what an entry says", () => {
  it("says who called, with words or without", () => {
    expect(words({ fromThem: true, kind: "call", text: "The cabin dates" }))
      .toEqual({ details: ["John called"], title: "The cabin dates" });
    expect(words({ fromThem: true, kind: "call" }).title).toBe("John called");
    expect(words({ fromThem: false, kind: "call" }).title)
      .toBe("You called John");
  });

  it("quotes one message, and lists a talk", () => {
    const message = (content: string, direction: "inbound" | "outbound") => ({
      content,
      direction,
      writtenAt: at,
    });
    const kind = "conversation";
    const channel = { id: "c", name: "Signal" };
    expect(
      words({
        channel,
        kind,
        messages: [message("Found one with a sauna.", "inbound")],
        title: "Cabin weekend",
      }),
    ).toEqual({
      details: ["John wrote", "on Signal"],
      text: "“Found one with a sauna.”",
      title: "Cabin weekend",
    });
    expect(words({ kind, messages: [message("On my way", "outbound")] }))
      .toEqual({ details: ["You wrote"], title: "On my way" });
    expect(
      words({
        kind,
        messages: [message("Free?", "outbound"), message("Sure", "inbound")],
      }),
    ).toEqual({
      details: [],
      messages: [{ by: "You", text: "Free?" }, { by: "John", text: "Sure" }],
      title: "2 messages",
    });
    expect(words({ channel, kind }).title).toBe("Message on Signal");
  });

  it("names who else came, not the person the page is about", () => {
    expect(
      words({
        category: { id: "m", name: "Meal" },
        feelings: [{ id: "h", name: "Happy" }],
        kind: "activity",
        people: [john, { id: "jane", name: "Jane Doe" }],
        text: "New focaccia.",
        title: "Dinner at theirs",
      }),
    ).toEqual({
      details: ["with Jane Doe", "meal", "happy"],
      text: "New focaccia.",
      title: "Dinner at theirs",
    });
  });

  it("counts people past the third", () => {
    expect(peopleWords(["Ada", "Ben"])).toBe("Ada and Ben");
    expect(peopleWords(["Ada", "Ben", "Cy"])).toBe("Ada, Ben, and Cy");
    expect(peopleWords(["Ada", "Ben", "Cy", "Di"])).toBe(
      "Ada, Ben, and 2 more",
    );
  });
});

describe("where an entry comes from", () => {
  it("reads the same from a person's history and from Today", () => {
    const history = entryOfTimeline({
      contactWasCaller: true,
      datePrecision: "full",
      excerpt: "The cabin dates",
      id: "1",
      kind: "call",
      occurredAt: at,
      updatedAt: at,
    });
    const today = entryOfInteraction({
      calledAt: at,
      contactWasCaller: true,
      content: "The cabin dates",
      createdAt: at,
      emotions: [],
      id: "1",
      kind: "call",
      person: john,
      updatedAt: at,
    });
    expect(entryWords(today, john)).toEqual(entryWords(history, john));
    expect(today.people).toEqual([john]);
  });

  it("keeps the title and the rest of a meeting and of a note", () => {
    expect(
      entryOfInteraction({
        createdAt: at,
        description: "New focaccia.",
        emotions: [],
        happenedAt: at,
        id: "2",
        kind: "activity",
        participants: [john],
        summary: "Dinner",
      }),
    ).toMatchObject({ people: [john], text: "New focaccia.", title: "Dinner" });
    expect(
      entryOfInteraction({
        body: "Prefers morning calls",
        createdAt: at,
        id: "3",
        isFavorited: true,
        kind: "note",
        person: john,
      }),
    ).toMatchObject({ people: [john], pinned: true });
  });
});
