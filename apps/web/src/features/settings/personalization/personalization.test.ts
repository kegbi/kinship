import { describe, expect, it } from "vitest";
import type { PersonalizationEntry } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { landing } from "./drag.ts";
import {
  inOrder,
  lastPlace,
  nameOf,
  newPlaces,
  usage,
} from "./personalization.ts";
import { sectionFrom } from "./sections.ts";

/** A list with these places, its entries called a, b, c, and so on. */
const list = (...places: readonly number[]) =>
  places.map((sortOrder, index) => ({
    id: "abcdefgh"[index],
    sortOrder,
  })) as unknown as readonly PersonalizationEntry[];
const ids = (entries: readonly PersonalizationEntry[]) =>
  entries.map(({ id }) => id).join("");
const places = (entries: readonly PersonalizationEntry[]) =>
  Object.fromEntries(entries.map(({ id, sortOrder }) => [id, sortOrder]));

describe("lists and labels", () => {
  it("opens the list the address names, and the first one otherwise", () => {
    expect(sectionFrom("?section=pet-categories").label).toBe("Pets");
    expect(sectionFrom("?section=horses").id).toBe("contact-method-types");
    expect(sectionFrom("").id).toBe("contact-method-types");
  });

  it("calls a relationship by both sides only where they differ", () => {
    const pair = (forwardLabel: string, reverseLabel: string) =>
      nameOf({
        forwardLabel,
        name: `${forwardLabel} / ${reverseLabel}`,
        reverseLabel,
      } as PersonalizationEntry);
    expect(pair("parent", "child")).toBe("parent / child");
    expect(pair("friend", "friend")).toBe("friend");
  });

  it("counts people where one has it once, and uses elsewhere", () => {
    expect(usage("tags", 1)).toBe("1 person");
    expect(usage("gender-options", 8)).toBe("8 people");
    expect(usage("contact-method-types", 1)).toBe("Used once");
    expect(usage("activity-types", 5)).toBe("Used 5 times");
    expect(usage("tags", 0)).toBe("Not used yet");
    expect(usage("reminder-rules", 0)).toBeUndefined();
  });

  it("keeps an entry the new order does not know at the end", () => {
    expect(ids(inOrder(list(1, 2, 3), ["c", "a"]))).toBe("cab");
  });

  it("saves only the places a move changes", () => {
    expect(places(newPlaces(list(1, 2, 3, 4), ["a", "c", "b", "d"])))
      .toEqual({ b: 3, c: 2 });
    expect(newPlaces(list(1, 2, 3), ["a", "b", "c"])).toEqual([]);
  });

  it("makes room where entries share a place, and starts over at the highest one", () => {
    expect(places(newPlaces(list(0, 0, 0), ["b", "a", "c"])))
      .toEqual({ a: 1, c: 2 });
    expect(places(newPlaces(list(9_999, 10_000, 10_000), ["b", "a", "c"])))
      .toEqual({ a: 1, b: 0, c: 2 });
  });

  it("puts a new entry behind the others, unless the list sorts itself", () => {
    expect(lastPlace("activity-types", list(3, 7))).toEqual({ sortOrder: 8 });
    expect(lastPlace("activity-types", [])).toEqual({ sortOrder: 0 });
    expect(lastPlace("activity-types", list(10_000)))
      .toEqual({ sortOrder: 10_000 });
    expect(lastPlace("tags", list(3, 7))).toEqual({});
  });

  it("drops a dragged row where its middle passed another one's", () => {
    const middles = [10, 30, 50, 70];
    expect(landing(middles, 1, 34)).toBe(1);
    expect(landing(middles, 1, 51)).toBe(2);
    expect(landing(middles, 1, 900)).toBe(3);
    expect(landing(middles, 2, 9)).toBe(0);
  });
});
