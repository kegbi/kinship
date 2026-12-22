import { describe, expect, it } from "vitest";
import type { PeopleDirectoryPerson } from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { Member } from "../../../lib/member.ts";
import {
  addressOf,
  choose,
  comingUpOf,
  inputOf,
  lastContactOf,
  letterOf,
  type ListQuery,
  namesOf,
  notChanged,
  queryOf,
  SELECTION_LIMIT,
  whoOf,
} from "./people-list.ts";

const member: Member = {
  effectiveTimezone: "Europe/Berlin",
  locale: "en-GB",
  nameOrder: "given_family_nickname",
  role: "owner",
  workspaceId: "w",
};
const today = "2026-12-21";
const person = (
  parts: Partial<PeopleDirectoryPerson> = {},
): PeopleDirectoryPerson => ({
  familyName: "Doe",
  givenName: "Jane",
  id: "jane",
  isPartial: false,
  isStarred: false,
  lifecycle: "active",
  tagCount: 0,
  tags: [],
  ...parts,
});

describe("PEOPLE-002 what the list is asked for", () => {
  const usual = "given-name";
  const everybody: ListQuery = {
    reachOut: false,
    search: "",
    sort: usual,
    starred: false,
    starredFirst: false,
    tagId: "",
  };

  it("keeps the filters in the address, and nothing that goes without saying", () => {
    const query = {
      ...everybody,
      reachOut: true,
      search: "jo d",
      sort: "last-contacted",
      starred: true,
      tagId: "00000000-0000-4000-8000-000000000001",
    } as const;
    const address = addressOf("/app/people", query, usual);
    expect(queryOf(new URL(address, "http://x").search, usual)).toEqual(query);
    expect(addressOf("/app/people", everybody, usual)).toBe("/app/people");
  });

  it("takes an address it cannot read as one without filters", () => {
    expect(queryOf("?sort=shoe-size&tag=friends&starred=yes", usual))
      .toEqual(everybody);
  });

  it("asks the server only for what narrows the list", () => {
    expect(inputOf("active", { ...everybody, reachOut: true })).toEqual({
      lifecycle: "active",
      limit: 50,
      reachOut: true,
      sort: usual,
    });
  });
});

describe("PEOPLE-002 what a row says", () => {
  it("puts people under the letter of the name they are sorted by", () => {
    const emile = person({ familyName: "Ångström", givenName: "Émile" });
    expect(letterOf(emile, "given-name")).toBe("E");
    expect(letterOf(emile, "family-name")).toBe("A");
    expect(letterOf(emile, "last-contacted")).toBe("");
    expect(
      letterOf(person({ givenName: "", nickname: "Mum" }), "given-name"),
    ).toBe("M");
    expect(letterOf(person({ givenName: "007" }), "given-name")).toBe("#");
  });

  it("says a nickname after the name, or in its place", () => {
    const order = member.nameOrder;
    expect(namesOf(person({ nickname: "Janie" }), order)).toEqual({
      name: "Jane Doe",
      nickname: "Janie",
    });
    expect(
      namesOf(
        person({ familyName: "", givenName: "", nickname: "Mum" }),
        order,
      ),
    ).toEqual({ name: "Mum" });
  });

  it("says who they are in somebody's words, or else by their work", () => {
    const occupation = { organizationName: "Acme", title: "Baker" };
    expect(whoOf(person({ description: "Next door", occupation })))
      .toBe("Next door");
    expect(whoOf(person({ occupation }))).toBe("Baker at Acme");
    expect(whoOf(person())).toBe("");
  });

  it("says when the last contact was, and when the next is late", () => {
    const cadence = {
      intervalCount: 2,
      intervalUnit: "week",
      nextDueAt: "2026-12-18T12:00:00Z",
    } as const;
    const late = person({ cadence, lastContactAt: "2026-12-04T12:00:00Z" });
    expect(lastContactOf(late, today, member)).toMatchObject({
      lateBy: "3 days late",
      words: "2 weeks ago",
    });
    expect(lastContactOf(person(), today, member).words).toBeUndefined();
  });

  it("says what comes up, sooner things plainer and late ones as late", () => {
    const task = (dueAt: string) =>
      comingUpOf(
        person({ comingUp: { dueAt, kind: "task", title: "Ladder" } }),
        today,
        member,
        new Date("2026-12-21T12:00:00Z"),
      );
    const birthday = (occursOn: string) =>
      comingUpOf(
        person({
          comingUp: {
            dateKind: "birthday",
            kind: "important-date",
            occursOn,
            title: "born",
          },
        }),
        today,
        member,
      );
    expect(task("2026-12-19T22:59:00Z")).toMatchObject({ is: "late" });
    // Its time has passed, though its day has not.
    expect(task("2026-12-21T11:00:00Z")).toMatchObject({ is: "late" });
    expect(task("2026-12-21T22:59:00Z")).toMatchObject({ when: "today" });
    expect(birthday("2026-12-24")).toEqual({
      is: "near",
      title: "Birthday",
      when: "Thursday",
    });
    expect(birthday("2027-02-02")).toMatchObject({ is: "far", when: "2 Feb" });
  });
});

describe("PEOPLE-009 choosing several people", () => {
  it("stops at as many as one change can take", () => {
    const crowd = Array.from(
      { length: SELECTION_LIMIT + 5 },
      (_, index) => person({ id: `p${index}` }),
    );
    const { full, selection } = choose(
      new Map([["first", "Somebody"]]),
      crowd,
      member.nameOrder,
    );
    expect(selection.size).toBe(SELECTION_LIMIT);
    expect(selection.has("first")).toBe(true);
    expect(full).toBe(true);
  });

  it("names whoever a change did not reach, with the reason", () => {
    expect(
      notChanged([
        { outcome: "done", personId: "a" },
        { code: "stale", outcome: "failed", personId: "b" },
        { outcome: "skipped", personId: "c" },
      ], new Map([["a", "Ada"], ["b", "Ben"], ["c", "Chloé"]])),
    ).toEqual([
      { id: "b", name: "Ben", reason: "changed by someone else just now" },
      {
        id: "c",
        name: "Chloé",
        reason: "you can’t change things here any more",
      },
    ]);
  });
});
